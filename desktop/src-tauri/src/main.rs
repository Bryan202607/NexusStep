// Lance le backend Python (sidecar) avec un jeton éphémère, attend son signal « prêt », puis ouvre la fenêtre avec l'adresse
// et le jeton injectés. Rien n'est stocké côté interface ; à la fermeture, le backend reçoit l'ordre de s'arrêter proprement
// (fin des sessions, fermeture de SQLite) avant d'être tué après 8 s.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const READY_PREFIX: &str = "NEXUSSTEP_READY ";

struct Backend {
    child: Mutex<Option<CommandChild>>,
    stopped: Arc<AtomicBool>,
}

fn random_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).expect("générateur aléatoire du système indisponible");
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Backend {
            child: Mutex::new(None),
            stopped: Arc::new(AtomicBool::new(false)),
        })
        .setup(|app| {
            let token = random_token();
            let (mut rx, child) = app
                .shell()
                .sidecar("nexusstep-backend")?
                .env("NEXUSSTEP_TOKEN", &token)
                .spawn()?;
            *app.state::<Backend>().child.lock().unwrap() = Some(child);
            let stopped = app.state::<Backend>().stopped.clone();
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                while let Some(event) = rx.recv().await {
                    match event {
                        CommandEvent::Stdout(line) => {
                            let text = String::from_utf8_lossy(&line);
                            if let Some(json) = text.trim().strip_prefix(READY_PREFIX) {
                                let port = serde_json::from_str::<serde_json::Value>(json)
                                    .ok()
                                    .and_then(|v| v["port"].as_u64());
                                if let Some(port) = port {
                                    let init = format!(
                                        "window.__NEXUSSTEP__ = {{ base: 'http://127.0.0.1:{}', token: '{}' }};",
                                        port, token
                                    );
                                    let _ = WebviewWindowBuilder::new(&handle, "main", WebviewUrl::default())
                                        .title("NexusStep")
                                        .inner_size(1440.0, 900.0)
                                        .min_inner_size(1100.0, 700.0)
                                        .initialization_script(&init)
                                        .build();
                                }
                            }
                        }
                        CommandEvent::Terminated(_) => {
                            stopped.store(true, Ordering::SeqCst);
                            // Le backend s'est arrêté (échec au démarrage ou arrêt demandé) : on ferme l'application.
                            handle.exit(0);
                            break;
                        }
                        _ => {}
                    }
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("échec de la construction de l'application");

    app.run(|handle, event| {
        if let RunEvent::ExitRequested { .. } = event {
            let backend = handle.state::<Backend>();
            let child = backend.child.lock().unwrap().take();
            if let Some(mut child) = child {
                let _ = child.write(b"shutdown\n"); // arrêt propre demandé au backend
                let deadline = Instant::now() + Duration::from_secs(8);
                while !backend.stopped.load(Ordering::SeqCst) && Instant::now() < deadline {
                    std::thread::sleep(Duration::from_millis(100));
                }
                let _ = child.kill(); // sans effet si le backend est déjà arrêté
            }
        }
    });
}
