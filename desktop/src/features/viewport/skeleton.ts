/** Brindille : 17 articulations COCO, 16 os, côtés gauche/droite distincts, quatre styles d'affichage. */
export const JOINTS = ["nose", "l_eye", "r_eye", "l_ear", "r_ear", "l_shoulder", "r_shoulder", "l_elbow", "r_elbow",
  "l_wrist", "r_wrist", "l_hip", "r_hip", "l_knee", "r_knee", "l_ankle", "r_ankle"] as const;
export const BONES: readonly [number, number][] = [[0, 1], [0, 2], [1, 3], [2, 4], [5, 6], [5, 7], [7, 9], [6, 8], [8, 10],
  [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];

export type Side = "left" | "right" | "center";
export const jointSide = (i: number): Side => (i === 0 ? "center" : i % 2 === 1 ? "left" : "right");
export const boneSide = ([a, b]: [number, number] | readonly [number, number]): Side => {
  const sa = jointSide(a), sb = jointSide(b);
  return sa === sb ? sa : sa === "center" ? sb : sb === "center" ? sa : "center";
};

export type StyleId = "classic" | "technical" | "minimal" | "diagnostic";
export interface SkeletonStyle {
  jointRadius: number; boneRadius: number; showJoints: boolean; wire: boolean; confidenceColors: boolean;
  colors: Record<Side, string>;
}
const SIDE = { left: "#36D5E8", right: "#3988FF", center: "#C9D3E0" };
export const STYLES: Record<StyleId, SkeletonStyle> = {
  classic: { jointRadius: 0.028, boneRadius: 0.014, showJoints: true, wire: false, confidenceColors: false, colors: SIDE },
  technical: { jointRadius: 0.018, boneRadius: 0.006, showJoints: true, wire: true, confidenceColors: false, colors: SIDE },
  minimal: { jointRadius: 0.0, boneRadius: 0.012, showJoints: false, wire: false, confidenceColors: false,
    colors: { left: "#9FB3C8", right: "#9FB3C8", center: "#9FB3C8" } },
  diagnostic: { jointRadius: 0.03, boneRadius: 0.012, showJoints: true, wire: false, confidenceColors: true, colors: SIDE },
};

/** Couleur de diagnostic selon la confiance (vert → orange → rouge). */
export const confidenceColor = (c: number): string => (c >= 0.7 ? "#28C88B" : c >= 0.45 ? "#F0AA48" : "#F05D68");
