/**
 * Web Audio API procedural sound synthesizer & configurable PA Station Announcement system.
 * Generates electric VVVF traction inverter motor hum, acceleration pitch sweep, braking hiss/pad friction,
 * continuous rail ambience, door opening/closing chimes, overspeed/EB alarms, and spoken announcements.
 */
export class AudioSystem {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private motorOsc1: OscillatorNode | null = null;
  private motorOsc2: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private rollNoiseGain: GainNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private brakeNoiseGain: GainNode | null = null;
  private ambientChordGain: GainNode | null = null;

  public muted = false;
  public soundVolume = 0.75;
  public musicVolume = 0.35;
  private initialized = false;
  private lastAlarmTime = 0;

  public onAnnouncementSubtitle?: (text: string) => void;

  /**
   * Initializes Web Audio graph upon first user gesture (satisfies browser autoplay policy).
   */
  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.soundVolume;
    this.masterGain.connect(this.ctx.destination);

    // 1. VVVF Electric Traction Motor Dual-Harmonic Synth
    this.motorGain = this.ctx.createGain();
    this.motorGain.gain.value = 0;

    const motorFilter = this.ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 680;

    this.motorOsc1 = this.ctx.createOscillator();
    this.motorOsc1.type = 'sawtooth';
    this.motorOsc1.frequency.value = 65;

    this.motorOsc2 = this.ctx.createOscillator();
    this.motorOsc2.type = 'triangle';
    this.motorOsc2.frequency.value = 130;

    this.motorOsc1.connect(motorFilter);
    this.motorOsc2.connect(motorFilter);
    motorFilter.connect(this.motorGain);
    this.motorGain.connect(this.masterGain);

    this.motorOsc1.start();
    this.motorOsc2.start();

    // 2. White/Pink Noise Buffer for Rail Rolling Ambience & Pneumatic Brake Friction
    const noiseBuffer = this.createNoiseBuffer(this.ctx, 2.0);

    const rollSource = this.ctx.createBufferSource();
    rollSource.buffer = noiseBuffer;
    rollSource.loop = true;

    this.rollFilter = this.ctx.createBiquadFilter();
    this.rollFilter.type = 'bandpass';
    this.rollFilter.frequency.value = 140;
    this.rollFilter.Q.value = 1.3;

    this.rollNoiseGain = this.ctx.createGain();
    this.rollNoiseGain.gain.value = 0;

    rollSource.connect(this.rollFilter);
    this.rollFilter.connect(this.rollNoiseGain);
    this.rollNoiseGain.connect(this.masterGain);
    rollSource.start();

    // 3. Braking Friction / Air Hiss Loop
    const brakeSource = this.ctx.createBufferSource();
    brakeSource.buffer = noiseBuffer;
    brakeSource.loop = true;

    const brakeFilter = this.ctx.createBiquadFilter();
    brakeFilter.type = 'bandpass';
    brakeFilter.frequency.value = 1950;
    brakeFilter.Q.value = 2.2;

    this.brakeNoiseGain = this.ctx.createGain();
    this.brakeNoiseGain.gain.value = 0;

    brakeSource.connect(brakeFilter);
    brakeFilter.connect(this.brakeNoiseGain);
    this.brakeNoiseGain.connect(this.masterGain);
    brakeSource.start();

    // 4. Subtle Atmospheric Menu / Journey Pad (controlled by musicVolume)
    this.ambientChordGain = this.ctx.createGain();
    this.ambientChordGain.gain.value = this.muted ? 0 : this.musicVolume * 0.05;
    this.ambientChordGain.connect(this.ctx.destination);

    for (const freq of [110, 164.81, 220]) {
      const padOsc = this.ctx.createOscillator();
      padOsc.type = 'sine';
      padOsc.frequency.value = freq;
      padOsc.connect(this.ambientChordGain);
      padOsc.start();
    }

    this.initialized = true;
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 2.5;
    }
    return buffer;
  }

  public setVolumes(soundVol: number, musicVol: number, muted: boolean): void {
    this.soundVolume = Math.max(0, Math.min(1, soundVol));
    this.musicVolume = Math.max(0, Math.min(1, musicVol));
    this.muted = muted;

    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.soundVolume, this.ctx.currentTime, 0.05);
    }
    if (this.ambientChordGain && this.ctx) {
      this.ambientChordGain.gain.setTargetAtTime(
        this.muted ? 0 : this.musicVolume * 0.05,
        this.ctx.currentTime,
        0.08
      );
    }
  }

  /**
   * Updates continuous train motor, rolling rail ambience, tunnel resonance & braking audio every frame.
   */
  public updateContinuous(
    speedKmh: number,
    powerNotch: number,
    brakeNotch: number,
    emergencyBrake: boolean,
    isOverspeed: boolean,
    inTunnelOrBridge: boolean,
    isPaused: boolean
  ): void {
    if (!this.initialized || !this.ctx || !this.motorGain || !this.rollNoiseGain || !this.brakeNoiseGain) {
      return;
    }

    const now = this.ctx.currentTime;
    if (isPaused || this.muted) {
      this.motorGain.gain.setTargetAtTime(0, now, 0.06);
      this.rollNoiseGain.gain.setTargetAtTime(0, now, 0.06);
      this.brakeNoiseGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const speedRatio = Math.min(1, speedKmh / 160);

    // VVVF Inverter frequency curve (distinctive stepped carrier + synchronous motor sweep)
    const baseFreq = speedKmh < 18 ? 85 + speedKmh * 6.5 : 75 + speedKmh * 2.35;
    this.motorOsc1?.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.motorOsc2?.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.05);

    const motorLoad = powerNotch > 0 ? 0.035 + (powerNotch / 5) * 0.085 : speedRatio * 0.022;
    const motorVol = speedKmh < 0.2 && powerNotch === 0 ? 0 : motorLoad;
    this.motorGain.gain.setTargetAtTime(motorVol, now, 0.08);

    // Rail rolling rumble (amplified inside tunnels/bridges!)
    const acousticBoost = inTunnelOrBridge ? 1.55 : 1.0;
    this.rollFilter?.frequency.setTargetAtTime(110 + speedRatio * 340, now, 0.08);
    this.rollNoiseGain.gain.setTargetAtTime(speedRatio * 0.16 * acousticBoost, now, 0.08);

    // Braking pneumatic & disc friction sound
    const brakeIntensity = emergencyBrake ? 1.25 : brakeNotch / 5;
    const brakeAudible = speedKmh > 0.4 && brakeIntensity > 0 ? brakeIntensity * Math.min(1, speedKmh / 25) * 0.085 : 0;
    this.brakeNoiseGain.gain.setTargetAtTime(brakeAudible, now, 0.06);

    // Periodic Cab Overspeed / Emergency Brake Warning Buzzer
    if ((isOverspeed || (emergencyBrake && speedKmh > 1)) && now - this.lastAlarmTime > 0.55) {
      this.lastAlarmTime = now;
      this.playTone(isOverspeed ? 1180 : 940, 0.18, 'square', 0.08);
    }
  }

  public playNotchClick(isBrake = false): void {
    this.playTone(isBrake ? 290 : 420, 0.035, 'triangle', 0.05);
  }

  public playPneumaticRelease(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(this.ctx, 0.28);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
  }

  /**
   * Plays authentic 3-note electronic EMU door warning chime + pneumatic slide.
   */
  public playDoorSequence(opening: boolean): void {
    if (!this.initialized || !this.ctx || this.muted) return;
    if (opening) {
      this.playTone(659.25, 0.16, 'sine', 0.09, 0);
      this.playTone(880.0, 0.22, 'sine', 0.09, 0.17);
    } else {
      this.playTone(880.0, 0.16, 'sine', 0.09, 0);
      this.playTone(659.25, 0.16, 'sine', 0.09, 0.18);
      this.playTone(523.25, 0.24, 'sine', 0.09, 0.36);
    }
    this.playPneumaticRelease();
  }

  public playStationBell(): void {
    this.playTone(587.33, 0.22, 'sine', 0.09, 0);
    this.playTone(880.0, 0.34, 'sine', 0.09, 0.22);
  }

  /**
   * Plays PA chime, displays bilingual/English subtitle banner, and speaks configurable PA announcement.
   */
  public playAnnouncement(text: string): void {
    this.onAnnouncementSubtitle?.(text);
    this.playStationBell();

    if (this.muted || this.soundVolume <= 0.02) return;
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'en-MY';
        utter.rate = 0.98;
        utter.pitch = 1.04;
        utter.volume = Math.min(1, this.soundVolume);
        window.speechSynthesis.speak(utter);
      } catch {
        // Speech synthesis gracefully skipped if unavailable in sandboxed browser
      }
    }
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const start = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }
}
