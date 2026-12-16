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
