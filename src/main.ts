import * as THREE from 'three';
import './style.css';
import {
  ANNOUNCEMENT_TEMPLATES,
  CAREER_MISSIONS,
  EAST_COAST_ROUTE,
  type MissionConfig,
  type StationConfig,
} from './config/routesConfig';
import { EcrlTrainModel } from './models/EcrlTrainModel';
import { TrackSystem } from './physics/TrackSystem';
import { TrainPhysics } from './physics/TrainPhysics';
import { SaveManager, type CareerProgress, type GameSettings } from './storage/SaveManager';
import { AudioSystem } from './systems/AudioSystem';
import { CAMERA_LABELS, CameraManager, type CameraMode } from './systems/CameraManager';
import { DoorAndPassengerSystem } from './systems/DoorAndPassengerSystem';
import { MissionAndScoring, type MissionScoreReport } from './systems/MissionAndScoring';
import { EnvironmentBuilder, type GraphicsQuality } from './world/EnvironmentBuilder';

class EcrlSimulatorApp {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly track: TrackSystem;
  private readonly physics: TrainPhysics;
  private readonly trainModel: EcrlTrainModel;
  private readonly environment: EnvironmentBuilder;
  private readonly cameraManager: CameraManager;
  private readonly doorPaxSystem: DoorAndPassengerSystem;
  private readonly audio: AudioSystem;
  private readonly missionScoring: MissionAndScoring;

  private settings: GameSettings;
  private careerProgress: CareerProgress;
  private selectedMissionId: string = CAREER_MISSIONS[0].id;

  private isPlaying = false;
  private isPaused = false;
  private settingsOpenedFromPause = false;
  private departureAnnounced = false;
  private approachingAnnouncedForStation = '';
  private journeyStartDistance = 300;
  private journeyEndDistance = 5900;

  private warningBannerTimer = 0;
  private warningOverrideText = '';
  private milestoneBannerTimer = 0;
  private paSubtitleTimer = 0;

  private lastFrameTime = performance.now();
  private holdIntervalId: number | null = null;

  constructor() {
    this.settings = SaveManager.loadSettings();
    this.careerProgress = SaveManager.loadCareer(CAREER_MISSIONS[0].id);

    // 1. Three.js WebGL Renderer
    const container = document.getElementById('canvas-container')!;
    this.renderer = new THREE.WebGLRenderer({
      antialias: this.settings.graphicsQuality !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, this.settings.graphicsQuality === 'low' ? 1.25 : 2)
    );
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = this.settings.graphicsQuality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    // 2. Core Simulation Systems
    this.scene = new THREE.Scene();
    this.track = new TrackSystem(EAST_COAST_ROUTE);
    this.physics = new TrainPhysics(300, EAST_COAST_ROUTE.defaultMaxSpeedKmh);

    this.trainModel = new EcrlTrainModel();
    this.scene.add(this.trainModel.root);

    this.environment = new EnvironmentBuilder(
      this.scene,
      this.track,
      this.settings.graphicsQuality
    );

    this.cameraManager = new CameraManager(
      window.innerWidth / window.innerHeight,
      this.trainModel,
      this.track,
      this.renderer.domElement
    );
    this.cameraManager.sensitivity = this.settings.cameraSensitivity;

    this.doorPaxSystem = new DoorAndPassengerSystem(this.scene, this.track, this.trainModel);
    this.audio = new AudioSystem();
    this.audio.setVolumes(
      this.settings.soundVolume,
      this.settings.musicVolume,
      this.settings.muted
    );
    this.missionScoring = new MissionAndScoring();

    this.wireSystemCallbacks();
    this.wireUiEvents();
    this.wireKeyboardAndResize();
    this.syncSettingsForm();
    this.updateMuteButtonIcon();

    // Place train cleanly at Kota Bharu Viaduct Station for live 3D Main Menu backdrop
    this.trainModel.update(
      this.track,
      this.physics.trackDistance,
      0,
      160,
      0,
      3,
      false,
      0,
      'CLOSED',
      'Wakaf Bharu',
      5600
    );

    // Start continuous render & simulation loop
    requestAnimationFrame((now) => this.loop(now));
  }

  private wireSystemCallbacks(): void {
    this.doorPaxSystem.onDoorSound = (opening) => {
      this.audio.playDoorSequence(opening);
    };

    this.doorPaxSystem.onSafetyPenalty = (reason) => {
      this.missionScoring.recordDoorWhileMovingAttempt();
      this.showTemporaryWarning(reason.toUpperCase(), 3.2);
    };

    this.doorPaxSystem.onArrivalTriggered = (station) => {
      this.audio.playAnnouncement(ANNOUNCEMENT_TEMPLATES.arrival(station.name));
    };

    this.doorPaxSystem.onStationExchangeComplete = (station, signedError) => {
      const totalPaxHandled =
        this.doorPaxSystem.totalBoardedSession + this.doorPaxSystem.totalAlightedSession;
      this.missionScoring.recordStationStopCompleted(
        station,
        signedError,
        this.physics.peakSpeedKmh,
        totalPaxHandled
      );
      this.showMilestoneBanner(
        `${station.name.toUpperCase()} BOARDING COMPLETE (STOP OFFSET: ${signedError >= 0 ? '+' : ''}${signedError.toFixed(2)} m)`,
        4.0
      );
    };

    this.missionScoring.onMilestoneWarning = (stationName, milestone, msg) => {
      this.showMilestoneBanner(msg, 4.2);
      this.audio.playStationBell();

      if (milestone === '2KM' && this.approachingAnnouncedForStation !== stationName) {
        this.approachingAnnouncedForStation = stationName;
        this.audio.playAnnouncement(ANNOUNCEMENT_TEMPLATES.approaching(stationName));
      }
    };

    this.missionScoring.onMissionComplete = (report) => {
      this.presentMissionResult(report);
    };

    this.audio.onAnnouncementSubtitle = (text) => {
      const el = document.getElementById('hud-pa-subtitle')!;
      el.textContent = `🔊 PA: "${text}"`;
      el.classList.remove('hidden');
      this.paSubtitleTimer = 6.5;
    };
  }

  private wireUiEvents(): void {
    // Main Menu navigation
    document.getElementById('btn-menu-career')?.addEventListener('click', () => {
      this.audio.init();
      this.renderCareerScreen();
      this.showScreen('career-screen');
    });

    document.getElementById('btn-menu-freedrive')?.addEventListener('click', () => {
      this.audio.init();
      this.startFreeDriveSession();
    });

    document.getElementById('btn-menu-howto')?.addEventListener('click', () => {
      this.audio.init();
      this.showScreen('howto-screen');
    });

    document.getElementById('btn-menu-settings')?.addEventListener('click', () => {
      this.audio.init();
      this.settingsOpenedFromPause = false;
      this.syncSettingsForm();
      this.showScreen('settings-screen');
    });

    document.getElementById('btn-menu-about')?.addEventListener('click', () => {
      this.audio.init();
      this.showScreen('about-screen');
    });

    // Modal Back / Close buttons
    document.getElementById('btn-career-back')?.addEventListener('click', () => {
      this.showScreen('main-menu-screen');
    });
    document.getElementById('btn-howto-close')?.addEventListener('click', () => {
      this.showScreen('main-menu-screen');
    });
    document.getElementById('btn-about-close')?.addEventListener('click', () => {
      this.showScreen('main-menu-screen');
    });
    document.getElementById('btn-settings-close')?.addEventListener('click', () => {
      this.applySettingsFromForm();
      if (this.settingsOpenedFromPause) {
        this.showScreen('pause-screen');
      } else {
        this.showScreen('main-menu-screen');
      }
    });

    // Live Settings changes
    document.getElementById('select-graphics')?.addEventListener('change', () => {
      this.applySettingsFromForm();
    });
    document.getElementById('range-sound')?.addEventListener('input', () => {
      this.applySettingsFromForm();
    });
    document.getElementById('range-music')?.addEventListener('input', () => {
      this.applySettingsFromForm();
    });
    document.getElementById('check-mute')?.addEventListener('change', () => {
      this.applySettingsFromForm();
    });
    document.getElementById('check-hud')?.addEventListener('change', () => {
      this.applySettingsFromForm();
    });
    document.getElementById('btn-fullscreen')?.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen().catch(() => {});
      } else {
        void document.exitFullscreen().catch(() => {});
      }
    });

    // HUD Camera Selector Pills
    for (const camNum of [1, 2, 3, 4] as CameraMode[]) {
      document.getElementById(`btn-cam-${camNum}`)?.addEventListener('click', () => {
        this.switchCamera(camNum);
      });
    }
    document.getElementById('btn-cam-cycle')?.addEventListener('click', () => {
      const next = this.cameraManager.cycleMode();
      this.syncCameraButtons(next);
    });

    // HUD Mute & Pause
    document.getElementById('btn-hud-mute')?.addEventListener('click', () => {
      this.audio.init();
      this.settings.muted = !this.settings.muted;
      this.audio.setVolumes(
        this.settings.soundVolume,
        this.settings.musicVolume,
        this.settings.muted
      );
      SaveManager.saveSettings(this.settings);
      this.updateMuteButtonIcon();
    });

    document.getElementById('btn-hud-pause')?.addEventListener('click', () => {
      this.togglePause();
    });

    // Pause Screen buttons
    document.getElementById('btn-pause-resume')?.addEventListener('click', () => {
      this.resumeFromPause();
    });
    document.getElementById('btn-pause-reset')?.addEventListener('click', () => {
      this.resetCurrentJourney();
    });
    document.getElementById('btn-pause-settings')?.addEventListener('click', () => {
      this.settingsOpenedFromPause = true;
      this.syncSettingsForm();
      this.showScreen('settings-screen');
    });
    document.getElementById('btn-pause-quit')?.addEventListener('click', () => {
      this.exitToMainMenu();
    });

    // Driving Control Deck (Supports BOTH single tap AND press-and-hold!)
    this.bindHoldableControl('btn-ctrl-power-up', () => this.commandPowerUp());
    this.bindHoldableControl('btn-ctrl-power-down', () => this.commandPowerDown());
    this.bindHoldableControl('btn-ctrl-brake-up', () => this.commandBrakeUp());

    document.getElementById('btn-ctrl-neutral')?.addEventListener('click', () => {
      this.commandNeutral();
    });
    document.getElementById('btn-ctrl-eb')?.addEventListener('click', () => {
      this.commandEmergencyBrake();
    });
    document.getElementById('btn-ctrl-doors')?.addEventListener('click', () => {
      this.commandToggleDoors();
    });

    // Result Screen actions
    document.getElementById('btn-result-retry')?.addEventListener('click', () => {
      if (this.missionScoring.activeMission) {
        this.startCareerMissionSession(this.missionScoring.activeMission);
      }
    });
    document.getElementById('btn-result-menu')?.addEventListener('click', () => {
      this.exitToMainMenu();
    });
    document.getElementById('btn-result-next')?.addEventListener('click', () => {
      const current = this.missionScoring.activeMission;
      const idx = CAREER_MISSIONS.findIndex((m) => m.id === current?.id);
      const nextMission = CAREER_MISSIONS[idx + 1];
      if (nextMission) {
        this.selectedMissionId = nextMission.id;
        this.startCareerMissionSession(nextMission);
      } else {
        this.renderCareerScreen();
        this.isPlaying = false;
        this.cameraManager.menuShowcaseActive = true;
        document.getElementById('driving-hud')?.classList.add('hidden');
        this.showScreen('career-screen');
      }
    });
  }

  private bindHoldableControl(elementId: string, action: () => void): void {
    const btn = document.getElementById(elementId);
    if (!btn) return;

    const clearHold = () => {
      if (this.holdIntervalId !== null) {
        window.clearInterval(this.holdIntervalId);
        this.holdIntervalId = null;
      }
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.audio.init();
      action();
      clearHold();
      const intervalMs = Math.round(240 / Math.max(0.5, this.settings.controlSensitivity));
      this.holdIntervalId = window.setInterval(() => {
        if (this.isPlaying && !this.isPaused) {
          action();
        }
      }, intervalMs);
    });

    btn.addEventListener('pointerup', clearHold);
    btn.addEventListener('pointercancel', clearHold);
    btn.addEventListener('pointerleave', clearHold);
  }

  private wireKeyboardAndResize(): void {
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.isPlaying) return;

        // Prevent browser scrolling on gameplay keys
        if (
          ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)
        ) {
          e.preventDefault();
        }

        if (e.code === 'Escape') {
          e.preventDefault();
          this.togglePause();
          return;
        }

        if (this.isPaused) return;
        this.audio.init();

        switch (e.code) {
          case 'KeyW':
          case 'ArrowUp':
            this.commandPowerUp();
            break;
          case 'KeyS':
          case 'ArrowDown':
            this.commandPowerDown();
            break;
          case 'Space':
            this.commandBrakeUp();
            break;
          case 'KeyN':
            this.commandNeutral();
            break;
          case 'KeyE':
            this.commandEmergencyBrake();
            break;
          case 'KeyD':
            this.commandToggleDoors();
            break;
          case 'Digit1':
            this.switchCamera(1);
            break;
          case 'Digit2':
            this.switchCamera(2);
            break;
          case 'Digit3':
            this.switchCamera(3);
            break;
          case 'Digit4':
            this.switchCamera(4);
            break;
          case 'KeyC': {
            const next = this.cameraManager.cycleMode();
            this.syncCameraButtons(next);
            break;
          }
        }
      },
      { passive: false }
    );

    window.addEventListener('resize', () => {
      this.cameraManager.resize(window.innerWidth, window.innerHeight);
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  // ==========================================================================
  // TRAIN CONTROL COMMANDS
  // ==========================================================================
  public commandPowerUp(): void {
    if (this.physics.emergencyBrake) {
      const released = this.physics.releaseEmergencyBrake();
      if (!released) {
        this.showTemporaryWarning('WAIT FOR SPEED < 7 KM/H TO RELEASE EMERGENCY BRAKE', 2.4);
      } else {
        this.audio.playPneumaticRelease();
      }
      return;
    }

    const doorsClosed = this.doorPaxSystem.areDoorsFullyClosed();
    const res = this.physics.increasePower(doorsClosed);
    if (res.blockedByDoors) {
      this.missionScoring.recordTractionBeforeDoorsClosed();
      this.showTemporaryWarning('TRACTION INTERLOCK: CLOSE DOORS BEFORE DEPARTING!', 2.8);
      return;
    }
    this.audio.playNotchClick(false);

    // Trigger departure PA announcement when leaving departure station for the first time
    if (!this.departureAnnounced && this.physics.powerNotch > 0) {
      this.departureAnnounced = true;
      const nextSt = this.getActiveNextStation();
      if (nextSt) {
        this.audio.playAnnouncement(ANNOUNCEMENT_TEMPLATES.departure(nextSt.name));
      }
    }
  }

  public commandPowerDown(): void {
    this.physics.decreasePower();
    this.audio.playNotchClick(false);
  }

  public commandBrakeUp(): void {
    if (this.physics.brakeNotch === 0) {
      this.audio.playPneumaticRelease();
    } else {
      this.audio.playNotchClick(true);
    }
    this.physics.increaseBrake();
  }

  public commandNeutral(): void {
    if (this.physics.emergencyBrake) {
      if (!this.physics.releaseEmergencyBrake()) {
        this.showTemporaryWarning('EMERGENCY BRAKE LATCHED UNTIL TRAIN NEARS HALT', 2.2);
        return;
      }
    }
    this.physics.setNeutral();
    this.audio.playPneumaticRelease();
  }

  public commandEmergencyBrake(): void {
    if (!this.physics.emergencyBrake) {
      this.physics.triggerEmergencyBrake();
      if (this.physics.speedMps > 1.0) {
        this.missionScoring.recordEmergencyBrake();
      }
      this.audio.playPneumaticRelease();
      this.showTemporaryWarning('EMERGENCY BRAKE ACTIVATED!', 3.2);
    } else {
      if (this.physics.releaseEmergencyBrake()) {
        this.showMilestoneBanner('EMERGENCY BRAKE RESET TO SERVICE BRAKE B2', 2.5);
      }
    }
  }

  public commandToggleDoors(): void {
    const res = this.doorPaxSystem.requestToggleDoors(
      this.physics.speedMps,
      this.physics.trackDistance
    );
    if (!res.ok) {
      this.showTemporaryWarning(res.message, 2.8);
    } else {
      this.showMilestoneBanner(res.message, 2.2);
    }
  }

  public switchCamera(mode: CameraMode): void {
    this.cameraManager.setMode(mode);
    this.syncCameraButtons(mode);
  }

  private syncCameraButtons(mode: CameraMode): void {
    for (const c of [1, 2, 3, 4] as CameraMode[]) {
      const btn = document.getElementById(`btn-cam-${c}`);
      btn?.classList.toggle('active', c === mode);
    }
    const labelEl = document.getElementById('hud-camera-label');
    if (labelEl) {
      labelEl.textContent = CAMERA_LABELS[mode];
    }
  }

  // ==========================================================================
  // CAREER & FREE DRIVE SESSION MANAGEMENT
  // ==========================================================================
  private renderCareerScreen(): void {
    const routeSummary = document.getElementById('career-route-summary')!;
    routeSummary.innerHTML = `
      <div><strong>Route:</strong> ${EAST_COAST_ROUTE.name}</div>
      <div><strong>Max Design Envelope:</strong> ${EAST_COAST_ROUTE.defaultMaxSpeedKmh} km/h • 6-Car ECRL EMU</div>
    `;

    const listEl = document.getElementById('mission-list')!;
    listEl.innerHTML = '';

    for (const mission of CAREER_MISSIONS) {
      const unlocked = this.careerProgress.unlockedMissionIds.includes(mission.id);
      const best = this.careerProgress.bestScores[mission.id];
      const item = document.createElement('button');
      item.type = 'button';
      item.id = `mission-card-${mission.number}`;
      item.className = `mission-item ${mission.id === this.selectedMissionId ? 'selected' : ''} ${unlocked ? '' : 'locked'}`;
      item.innerHTML = `
        <div class="mission-item-top">
          <span>MISSION 0${mission.number}</span>
          <span>${unlocked ? (best !== undefined ? `BEST: ${best}/100` : 'AVAILABLE') : '🔒 LOCKED'}</span>
        </div>
        <div class="mission-item-title">${mission.title}</div>
        <div class="mission-item-sub">${mission.subtitle}</div>
      `;

      if (unlocked) {
        item.addEventListener('click', () => {
          this.selectedMissionId = mission.id;
          this.renderCareerScreen();
        });
      }
      listEl.appendChild(item);
    }

    const selected =
      CAREER_MISSIONS.find((m) => m.id === this.selectedMissionId) ?? CAREER_MISSIONS[0];
    const depSt = this.track.getStationById(selected.departureStationId)!;
    const destSt = this.track.getStationById(selected.destinationStationId)!;
    const distKm = ((destSt.trackDistance - depSt.trackDistance) / 1000).toFixed(1);
    const mins = Math.floor(selected.targetDurationSec / 60);
    const secs = String(selected.targetDurationSec % 60).padStart(2, '0');

    const detailEl = document.getElementById('mission-detail-card')!;
    detailEl.innerHTML = `
      <div>
        <span class="section-tag">MISSION 0${selected.number} BRIEFING</span>
        <h3 style="font-size:1.25rem;margin:4px 0 8px;">${selected.title}</h3>
        <p style="font-size:0.88rem;color:var(--text-secondary);line-height:1.5;">${selected.briefing}</p>

        <div class="detail-meta-grid">
          <div class="meta-tile"><span class="k">DEPARTURE</span><span class="v">${depSt.name} (${depSt.code})</span></div>
          <div class="meta-tile"><span class="k">DESTINATION</span><span class="v">${destSt.name} (${destSt.code})</span></div>
          <div class="meta-tile"><span class="k">DISTANCE</span><span class="v">${distKm} km</span></div>
          <div class="meta-tile"><span class="k">TARGET TIME</span><span class="v">${mins}m ${secs}s</span></div>
          <div class="meta-tile"><span class="k">WEATHER</span><span class="v">${selected.weather.toUpperCase()}</span></div>
          <div class="meta-tile"><span class="k">STOP TOLERANCE</span><span class="v">±${destSt.stoppingTolerance} m (±${destSt.perfectTolerance} m Ideal)</span></div>
        </div>
      </div>

      <button id="btn-launch-mission" class="cta-btn" type="button" style="width:100%;padding:13px;">
        BEGIN JOURNEY • ${depSt.code} → ${destSt.code}
      </button>
    `;

    document.getElementById('btn-launch-mission')?.addEventListener('click', () => {
      this.startCareerMissionSession(selected);
    });
  }

  public startCareerMissionSession(mission: MissionConfig): void {
    const dep = this.track.getStationById(mission.departureStationId)!;
    const dest = this.track.getStationById(mission.destinationStationId)!;

    this.journeyStartDistance = dep.trackDistance;
    this.journeyEndDistance = dest.trackDistance;
    this.departureAnnounced = false;
    this.approachingAnnouncedForStation = '';

    this.physics.reset(dep.trackDistance);
    this.doorPaxSystem.resetSession(dep.id);
    this.missionScoring.startCareerMission(mission);
    this.environment.setWeather(mission.weather);
    this.environment.update(dep.trackDistance);

    this.isPlaying = true;
    this.isPaused = false;
    this.cameraManager.menuShowcaseActive = false;
    this.switchCamera(1);

    this.hideAllScreens();
    const hud = document.getElementById('driving-hud')!;
    hud.classList.toggle('hidden', !this.settings.hudVisible);
    document.getElementById('hud-mode-badge')!.textContent = `CAREER • M0${mission.number}`;
    this.showMilestoneBanner(
      `READY AT ${dep.name.toUpperCase()} — PRESS [W] / [▲ POWER +] TO RELEASE BRAKE & DEPART`,
      5.0
    );
  }

  public startFreeDriveSession(): void {
    const startSt = EAST_COAST_ROUTE.stations[0];
    const lastSt = EAST_COAST_ROUTE.stations[EAST_COAST_ROUTE.stations.length - 1];

    this.journeyStartDistance = startSt.trackDistance;
    this.journeyEndDistance = lastSt.trackDistance;
    this.departureAnnounced = false;
    this.approachingAnnouncedForStation = '';

    this.physics.reset(startSt.trackDistance);
    this.doorPaxSystem.resetSession(startSt.id);
    this.missionScoring.startFreeDrive();
    this.environment.setWeather('sunny');
    this.environment.update(startSt.trackDistance);

    this.isPlaying = true;
    this.isPaused = false;
    this.cameraManager.menuShowcaseActive = false;
    this.switchCamera(1);

    this.hideAllScreens();
    const hud = document.getElementById('driving-hud')!;
    hud.classList.toggle('hidden', !this.settings.hudVisible);
    document.getElementById('hud-mode-badge')!.textContent = 'FREE DRIVE • 160 KM/H';
    this.showMilestoneBanner(
      `FREE DRIVE AT ${startSt.name.toUpperCase()} — PRESS [W] / [▲ POWER +] TO DEPART`,
      4.5
    );
  }

  private resetCurrentJourney(): void {
    if (this.missionScoring.mode === 'CAREER' && this.missionScoring.activeMission) {
      this.startCareerMissionSession(this.missionScoring.activeMission);
    } else {
      this.startFreeDriveSession();
    }
  }

  private togglePause(): void {
    if (!this.isPlaying) return;
    if (this.isPaused) {
      this.resumeFromPause();
    } else {
      this.isPaused = true;
      this.showScreen('pause-screen');
    }
  }

  private resumeFromPause(): void {
    this.isPaused = false;
    this.hideAllScreens();
  }

  private exitToMainMenu(): void {
    this.isPlaying = false;
    this.isPaused = false;
    this.missionScoring.mode = 'MENU';
    this.cameraManager.menuShowcaseActive = true;
    this.physics.reset(300);
    this.doorPaxSystem.resetSession('kota-bharu');
    this.environment.setWeather('sunny');
    document.getElementById('driving-hud')?.classList.add('hidden');
    this.showScreen('main-menu-screen');
  }

  private presentMissionResult(report: MissionScoreReport): void {
    this.isPaused = true;
    const mission = this.missionScoring.activeMission;

    if (mission) {
      const prevBest = this.careerProgress.bestScores[mission.id] ?? -1;
      if (report.finalScore > prevBest) {
        this.careerProgress.bestScores[mission.id] = report.finalScore;
        this.careerProgress.bestRatings[mission.id] = report.driverRating;
      }

      // Unlock subsequent mission when destination wasn't missed and score >= 45
      const idx = CAREER_MISSIONS.findIndex((m) => m.id === mission.id);
      const nextM = CAREER_MISSIONS[idx + 1];
      const nextBtn = document.getElementById('btn-result-next') as HTMLButtonElement;

      if (!report.missedDestination && report.finalScore >= 40 && nextM) {
        if (!this.careerProgress.unlockedMissionIds.includes(nextM.id)) {
          this.careerProgress.unlockedMissionIds.push(nextM.id);
        }
        nextBtn.style.display = 'inline-block';
        nextBtn.textContent = `CONTINUE TO MISSION 0${nextM.number} →`;
      } else if (!nextM && !report.missedDestination) {
        nextBtn.style.display = 'inline-block';
        nextBtn.textContent = 'CAREER OVERVIEW →';
      } else {
        nextBtn.style.display = 'none';
      }

      SaveManager.saveCareer(this.careerProgress);
    }

    document.getElementById('result-title')!.textContent = report.missedDestination
      ? 'Station Overshot — Assessment Incomplete'
      : `${mission?.title ?? 'Mission'} Complete`;
    document.getElementById('result-rating-pill')!.textContent = report.driverRating;
    document.getElementById('result-final-score')!.textContent = String(report.finalScore);

    const barsEl = document.getElementById('result-breakdown-bars')!;
    const cats = [
      { name: 'Stopping Accuracy', val: report.stoppingScore, max: 30 },
      { name: 'Speed Management', val: report.speedScore, max: 25 },
      { name: 'Schedule Adherence', val: report.arrivalTimeScore, max: 25 },
      { name: 'Passenger Safety', val: report.safetyScore, max: 20 },
    ];
    barsEl.innerHTML = cats
      .map(
        (c) => `
      <div>
        <div class="b-row-top"><span>${c.name}</span><span class="mono-val">${c.val} / ${c.max}</span></div>
        <div class="b-bar-bg"><div class="b-bar-fill" style="width:${(c.val / c.max) * 100}%"></div></div>
      </div>
    `
      )
      .join('');

    const durMin = Math.floor(report.journeyDurationSec / 60);
    const durSec = String(Math.round(report.journeyDurationSec % 60)).padStart(2, '0');
    const stopStr =
      report.finalStoppingErrorMetres === null
        ? 'MISSED'
        : `${report.finalStoppingErrorMetres >= 0 ? '+' : ''}${report.finalStoppingErrorMetres.toFixed(2)} m`;

    document.getElementById('result-telemetry-list')!.innerHTML = `
      <div class="meta-tile"><span class="k">JOURNEY DURATION</span><span class="v mono-val">${durMin}m ${durSec}s</span></div>
      <div class="meta-tile"><span class="k">PEAK SPEED</span><span class="v mono-val">${report.maxSpeedKmh.toFixed(1)} km/h</span></div>
      <div class="meta-tile"><span class="k">STOPPING OFFSET</span><span class="v mono-val">${stopStr}</span></div>
      <div class="meta-tile"><span class="k">PAX BOARDED/EXITED</span><span class="v mono-val">${report.passengersHandled} pax</span></div>
    `;

    const penList = document.getElementById('result-penalties-list')!;
    if (report.penalties.length === 0) {
      penList.innerHTML = `<li style="color:var(--emerald-ok);font-weight:700;">✓ Flawless operation — Zero penalties recorded!</li>`;
    } else {
      penList.innerHTML = report.penalties
        .map(
          (p) =>
            `<li>• ${p.label} <strong class="mono-val" style="color:var(--crimson-alert);">(-${p.pointsDeducted} pts)</strong></li>`
        )
        .join('');
    }

    this.showScreen('result-screen');
  }

  // ==========================================================================
  // SETTINGS & UI HELPERS
  // ==========================================================================
  private syncSettingsForm(): void {
    (document.getElementById('select-graphics') as HTMLSelectElement).value =
      this.settings.graphicsQuality;
    (document.getElementById('range-sound') as HTMLInputElement).value = String(
      Math.round(this.settings.soundVolume * 100)
    );
    (document.getElementById('range-music') as HTMLInputElement).value = String(
      Math.round(this.settings.musicVolume * 100)
    );
    (document.getElementById('check-mute') as HTMLInputElement).checked = this.settings.muted;
    (document.getElementById('range-cam-sens') as HTMLInputElement).value = String(
      Math.round(this.settings.cameraSensitivity * 100)
    );
    (document.getElementById('range-ctrl-sens') as HTMLInputElement).value = String(
      Math.round(this.settings.controlSensitivity * 100)
    );
    (document.getElementById('check-hud') as HTMLInputElement).checked = this.settings.hudVisible;
  }

  private applySettingsFromForm(): void {
    const newQuality = (document.getElementById('select-graphics') as HTMLSelectElement)
      .value as GraphicsQuality;
    if (newQuality !== this.settings.graphicsQuality) {
      this.settings.graphicsQuality = newQuality;
      this.environment.setGraphicsQuality(newQuality);
      this.renderer.shadowMap.enabled = newQuality !== 'low';
    }

    this.settings.soundVolume =
      Number((document.getElementById('range-sound') as HTMLInputElement).value) / 100;
    this.settings.musicVolume =
      Number((document.getElementById('range-music') as HTMLInputElement).value) / 100;
    this.settings.muted = (document.getElementById('check-mute') as HTMLInputElement).checked;
    this.settings.cameraSensitivity =
      Number((document.getElementById('range-cam-sens') as HTMLInputElement).value) / 100;
    this.settings.controlSensitivity =
      Number((document.getElementById('range-ctrl-sens') as HTMLInputElement).value) / 100;
    this.settings.hudVisible = (document.getElementById('check-hud') as HTMLInputElement).checked;

    this.cameraManager.sensitivity = this.settings.cameraSensitivity;
    this.audio.setVolumes(
      this.settings.soundVolume,
      this.settings.musicVolume,
      this.settings.muted
    );
    this.updateMuteButtonIcon();

    if (this.isPlaying) {
      document
        .getElementById('driving-hud')
        ?.classList.toggle('hidden', !this.settings.hudVisible);
    }

    SaveManager.saveSettings(this.settings);
  }

  private updateMuteButtonIcon(): void {
    const btn = document.getElementById('btn-hud-mute');
    if (btn) {
      btn.textContent = this.settings.muted ? '🔇' : '🔊';
    }
  }

  private showScreen(screenId: string): void {
    for (const el of Array.from(document.querySelectorAll('.overlay-screen'))) {
      el.classList.toggle('active', el.id === screenId);
    }
  }

  private hideAllScreens(): void {
    for (const el of Array.from(document.querySelectorAll('.overlay-screen'))) {
      el.classList.remove('active');
    }
  }

  private showTemporaryWarning(text: string, durationSec: number): void {
    this.warningOverrideText = text;
    this.warningBannerTimer = durationSec;
  }

  private showMilestoneBanner(text: string, durationSec: number): void {
    const el = document.getElementById('hud-milestone-banner')!;
    el.textContent = text;
    el.classList.remove('hidden');
    this.milestoneBannerTimer = durationSec;
  }

  private getActiveNextStation(): StationConfig | null {
    if (this.missionScoring.mode === 'CAREER' && this.missionScoring.activeMission) {
      const m = this.missionScoring.activeMission;
      const allowed = [...m.intermediateStationIds, m.destinationStationId];
      return this.track.getNextStation(this.physics.trackDistance, allowed);
    }
    return this.track.getNextStation(this.physics.trackDistance);
  }

  // ==========================================================================
  // MAIN SIMULATION & RENDERING LOOP
  // ==========================================================================
  private loop(now: number): void {
    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const frameDt = Math.max(0.001, Math.min(rawDt, 0.35));

    if (this.isPlaying && !this.isPaused) {
      const maxSubStep = 0.025;
      const steps = Math.max(1, Math.ceil(frameDt / maxSubStep));
      const subDt = frameDt / steps;

      let physState = this.physics.getState();
      let zone = this.track.getZoneAt(this.physics.trackDistance);
      let nextStation = this.getActiveNextStation();
      let distToNext = 0;

      for (let i = 0; i < steps; i++) {
        if (this.isPaused) break;
        const pose = this.track.getPose(this.physics.trackDistance);
        zone = this.track.getZoneAt(this.physics.trackDistance);
        const activeLimit =
          this.missionScoring.mode === 'CAREER' && this.missionScoring.activeMission
            ? Math.min(this.missionScoring.activeMission.maxSpeedKmh, zone.speedLimitKmh)
            : zone.speedLimitKmh;

        const doorsClosed = this.doorPaxSystem.areDoorsFullyClosed();
        physState = this.physics.update(subDt, pose.grade, activeLimit, doorsClosed);
        this.doorPaxSystem.update(subDt, physState.trackDistance, physState.speedMps);

        nextStation = this.getActiveNextStation();
        distToNext = nextStation ? nextStation.trackDistance - physState.trackDistance : 0;

        this.missionScoring.update(
          subDt,
          physState.trackDistance,
          physState.isOverspeed,
          nextStation,
          physState.peakSpeedKmh,
          this.doorPaxSystem.totalBoardedSession + this.doorPaxSystem.totalAlightedSession
        );
      }

      const nextName = nextStation ? nextStation.name : 'OPEN CORRIDOR';
      this.environment.update(physState.trackDistance);
      this.trainModel.update(
        this.track,
        physState.trackDistance,
        physState.speedKmh,
        physState.activeSpeedLimitKmh,
        physState.powerNotch,
        physState.brakeNotch,
        physState.emergencyBrake,
        this.doorPaxSystem.doorOpenRatio,
        this.doorPaxSystem.doorState,
        nextName,
        distToNext
      );

      const inTunnelOrBridge = zone.type === 'tunnel' || zone.type === 'bridge';
      this.audio.updateContinuous(
        physState.speedKmh,
        physState.powerNotch,
        physState.brakeNotch,
        physState.emergencyBrake,
        physState.isOverspeed,
        inTunnelOrBridge,
        false
      );

      this.updateHudDom(physState, zone.label ?? 'ECRL Corridor', nextStation, distToNext, frameDt);
    } else {
      this.audio.updateContinuous(0, 0, 0, false, false, false, true);
    }

    this.cameraManager.update(frameDt, this.physics.trackDistance, this.physics.speedMps * 3.6);
    this.renderer.render(this.scene, this.cameraManager.camera);

    requestAnimationFrame((t) => this.loop(t));
  }

  private updateHudDom(
    phys: ReturnType<TrainPhysics['getState']>,
    zoneLabel: string,
    nextStation: StationConfig | null,
    distToNext: number,
    dt: number
  ): void {
    // Elapsed Timer
    const totalSec = Math.floor(this.missionScoring.elapsedJourneySec);
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const ss = String(totalSec % 60).padStart(2, '0');
    document.getElementById('hud-timer')!.textContent = `${mm}:${ss}`;

    // Next Station & Distance
    document.getElementById('hud-next-station')!.textContent = nextStation
      ? `${nextStation.name.toUpperCase()} (${nextStation.code})`
      : 'FREE CORRIDOR';

    const distEl = document.getElementById('hud-station-distance')!;
    if (!nextStation) {
      distEl.textContent = `${(phys.odometerMetres / 1000).toFixed(2)} km driven`;
    } else if (Math.abs(distToNext) >= 1000) {
      distEl.textContent = `${(distToNext / 1000).toFixed(2)} km`;
    } else {
      distEl.textContent = `${distToNext.toFixed(1)} m`;
    }

    // Journey Progress Fill
    const span = Math.max(100, this.journeyEndDistance - this.journeyStartDistance);
    const pct = Math.max(
      0,
      Math.min(100, ((phys.trackDistance - this.journeyStartDistance) / span) * 100)
    );
    (document.getElementById('hud-progress-fill') as HTMLElement).style.width = `${pct}%`;

    // Speedometer & Speed Limit
    const speedRounded = Math.round(phys.speedKmh);
    const speedEl = document.getElementById('hud-speed-value')!;
    speedEl.textContent = String(speedRounded).padStart(3, '0');
    speedEl.classList.toggle('overspeed', phys.isOverspeed);

    document.getElementById('hud-max-speed')!.textContent = String(phys.activeSpeedLimitKmh);

    const speedBar = document.getElementById('hud-speed-bar-fill') as HTMLElement;
    speedBar.style.width = `${Math.min(100, (phys.speedKmh / 162) * 100)}%`;
    speedBar.classList.toggle('overspeed', phys.isOverspeed);

    document.getElementById('hud-est-stop')!.textContent =
      `B4 STOP: ${Math.round(phys.estimatedStopDistB4)} m`;
    document.getElementById('hud-zone-label')!.textContent = zoneLabel.toUpperCase();

    // Power & Brake Notches
    document.getElementById('hud-power-notch')!.textContent = `P${phys.powerNotch}`;
    document.getElementById('hud-brake-notch')!.textContent = phys.emergencyBrake
      ? 'EB'
      : `B${phys.brakeNotch}`;

    // Doors & Passenger Boarding Sequence
    const doorEl = document.getElementById('hud-door-status')!;
    doorEl.textContent = this.doorPaxSystem.doorState;
    doorEl.className = `door-badge ${this.doorPaxSystem.doorState === 'CLOSED' ? 'closed' : 'open'}`;

    document.getElementById('hud-pax-count')!.textContent = String(
      this.doorPaxSystem.onboardPassengerCount
    );

    const seqLine = document.getElementById('hud-sequence-status')!;
    switch (this.doorPaxSystem.sequencePhase) {
      case 'ARRIVING_STOPPED':
        seqLine.textContent = 'Train halted in platform zone • Unlocking doors...';
        break;
      case 'DOORS_OPENING':
        seqLine.textContent = 'Platform doors opening...';
        break;
      case 'PASSENGERS_ALIGHTING':
        seqLine.textContent = 'Passengers alighting onto station platform...';
        break;
      case 'PASSENGERS_BOARDING':
        seqLine.textContent = 'Waiting passengers boarding coaches...';
        break;
      case 'DOORS_CLOSING':
        seqLine.textContent = 'Boarding complete • Closing plug doors...';
        break;
      case 'READY_TO_DEPART':
        seqLine.textContent = '✓ Doors locked • Apply Power (W / ▲) to depart';
        break;
      default:
        seqLine.textContent =
          phys.speedKmh < 0.3
            ? 'Stationary • Release brakes & step up Power to move'
            : 'Doors locked & interlocked • En route';
        break;
    }

    // Station Stopping Alignment Meter (automatically shown within 350m of target station)
    const stopGuide = document.getElementById('hud-stop-guide')!;
    if (nextStation && distToNext <= 350 && distToNext >= -45) {
      stopGuide.classList.remove('hidden');
      const signedOffset = phys.trackDistance - nextStation.trackDistance; // negative = approaching, 0 = exact marker, positive = overshot
      const offsetEl = document.getElementById('hud-stop-offset-text')!;
      offsetEl.textContent =
        signedOffset < -nextStation.stoppingTolerance
          ? `${Math.abs(signedOffset).toFixed(1)} m TO MARKER`
          : `${signedOffset >= 0 ? '+' : ''}${signedOffset.toFixed(2)} m ${Math.abs(signedOffset) <= nextStation.stoppingTolerance ? '(IN ZONE)' : '(OVERSHOT)'}`;

      // Map [-65m .. +65m] across [0% .. 100%] of the alignment bar (so 50% = exact 0.0m stop!)
      const barPct = Math.max(2, Math.min(98, 50 + (signedOffset / 65) * 50));
      (document.getElementById('hud-stop-train-dot') as HTMLElement).style.left = `${barPct}%`;
    } else {
      stopGuide.classList.add('hidden');
    }

    // Warning Banners (Overspeed, Emergency Brake, or temporary safety interlock warnings)
    const warnEl = document.getElementById('hud-warning-banner')!;
    if (this.warningBannerTimer > 0) {
      this.warningBannerTimer -= dt;
      warnEl.textContent = `⚠ ${this.warningOverrideText}`;
      warnEl.classList.remove('hidden');
    } else if (phys.isOverspeed) {
      warnEl.textContent = `⚠ OVERSPEED! REDUCE SPEED BELOW ${phys.activeSpeedLimitKmh} KM/H`;
      warnEl.classList.remove('hidden');
    } else if (phys.emergencyBrake) {
      warnEl.textContent = '⚠ EMERGENCY BRAKE ENGAGED';
      warnEl.classList.remove('hidden');
    } else {
      warnEl.classList.add('hidden');
    }

    if (this.milestoneBannerTimer > 0) {
      this.milestoneBannerTimer -= dt;
      if (this.milestoneBannerTimer <= 0) {
        document.getElementById('hud-milestone-banner')?.classList.add('hidden');
      }
    }

    if (this.paSubtitleTimer > 0) {
      this.paSubtitleTimer -= dt;
      if (this.paSubtitleTimer <= 0) {
        document.getElementById('hud-pa-subtitle')?.classList.add('hidden');
      }
    }
  }

  /**
   * Diagnostic state snapshot & test helpers used for automated end-to-end verification.
   */
  public getDiagnostics() {
    const next = this.getActiveNextStation();
    return {
      isPlaying: this.isPlaying,
      isPaused: this.isPaused,
      mode: this.missionScoring.mode,
      cameraMode: this.cameraManager.mode,
      trackDistance: Number(this.physics.trackDistance.toFixed(2)),
      speedKmh: Number((this.physics.speedMps * 3.6).toFixed(2)),
      powerNotch: this.physics.powerNotch,
      brakeNotch: this.physics.brakeNotch,
      emergencyBrake: this.physics.emergencyBrake,
      doorState: this.doorPaxSystem.doorState,
      sequencePhase: this.doorPaxSystem.sequencePhase,
      onboardPassengers: this.doorPaxSystem.onboardPassengerCount,
      nextStation: next?.name ?? null,
      distanceToNextStation: next ? Number((next.trackDistance - this.physics.trackDistance).toFixed(2)) : null,
    };
  }

  /**
   * Advances simulation positioning near an upcoming station approach (e.g. 260m before Wakaf Bharu)
   * ONLY when explicitly invoked via console diagnostics for fast automated station-arrival testing.
   */
  public debugTeleportApproach(distanceMetres: number, speedKmh: number): void {
    this.physics.trackDistance = distanceMetres;
    this.physics.speedMps = speedKmh / 3.6;
    this.environment.update(distanceMetres);
  }
}

// Initialize application & attach diagnostic handle
const app = new EcrlSimulatorApp();
(window as unknown as { __ECRL_APP__: EcrlSimulatorApp }).__ECRL_APP__ = app;
