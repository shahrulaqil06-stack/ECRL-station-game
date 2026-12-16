import type { GraphicsQuality } from '../world/EnvironmentBuilder';

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  soundVolume: number;
  musicVolume: number;
  muted: boolean;
  cameraSensitivity: number;
  controlSensitivity: number;
  hudVisible: boolean;
}

export interface CareerProgress {
  unlockedMissionIds: string[];
  bestScores: Record<string, number>;
  bestRatings: Record<string, string>;
}

const SETTINGS_KEY = 'ecrl_driver_exp_settings_v1';
const CAREER_KEY = 'ecrl_driver_exp_career_v1';

export class SaveManager {
  public static isMobileDevice(): boolean {
    return (
      window.innerWidth <= 860 ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    );
  }

  public static isSoftwareRenderer(): boolean {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl');
      if (!gl) return false;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
        : String(gl.getParameter(gl.RENDERER));
      return /SwiftShader|llvmpipe|Software|Basic Render/i.test(renderer);
    } catch {
      return false;
    }
  }

  public static loadSettings(): GameSettings {
    const defaultQuality: GraphicsQuality = this.isSoftwareRenderer()
      ? 'low'
      : this.isMobileDevice()
        ? 'medium'
        : 'high';
    const defaults: GameSettings = {
      graphicsQuality: defaultQuality,
      soundVolume: 0.75,
      musicVolume: 0.35,
      muted: false,
      cameraSensitivity: 1.0,
      controlSensitivity: 1.0,
      hudVisible: true,
    };

    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      return { ...defaults, ...parsed };
    } catch {
      return defaults;
    }
  }

  public static saveSettings(settings: GameSettings): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors in restricted webviews
    }
  }

  public static loadCareer(firstMissionId: string): CareerProgress {
    const defaults: CareerProgress = {
      unlockedMissionIds: [firstMissionId],
      bestScores: {},
      bestRatings: {},
    };
    try {
      const raw = localStorage.getItem(CAREER_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<CareerProgress>;
      const unlocked = Array.from(
        new Set([firstMissionId, ...(parsed.unlockedMissionIds ?? [])])
      );
      return {
        unlockedMissionIds: unlocked,
        bestScores: parsed.bestScores ?? {},
        bestRatings: parsed.bestRatings ?? {},
      };
    } catch {
      return defaults;
    }
  }

  public static saveCareer(progress: CareerProgress): void {
    try {
      localStorage.setItem(CAREER_KEY, JSON.stringify(progress));
    } catch {
      // Ignore storage quota errors
    }
  }
}
