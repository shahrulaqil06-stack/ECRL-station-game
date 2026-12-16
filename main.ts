import './style.css'
import heroImg from './assets/hero.png'
import typescriptLogo from './assets/typescript.svg'
import viteLogo from './assets/vite.svg'
import { setupCounter } from './counter.ts'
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
document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
<section id="center">
  <div class="hero">
    <img src="${heroImg}" class="base" width="170" height="179">
    <img src="${typescriptLogo}" class="framework" alt="TypeScript logo"/>
    <img src="${viteLogo}" class="vite" alt="Vite logo" />
  </div>
  <div>
    <h1>Get started</h1>
    <p>Edit <code>src/main.ts</code> and save to test <code>HMR</code></p>
  </div>
  <button id="counter" type="button" class="counter"></button>
</section>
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
<div class="ticks"></div>
  private settings: GameSettings;
  private careerProgress: CareerProgress;
  private selectedMissionId: string = CAREER_MISSIONS[0].id;
