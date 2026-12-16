      const car = this.carGroups[i];
      car.position.copy(pose.position);
      track.getOrientationQuaternion(pose, car.quaternion);
    }
    // Rotate bogie wheelsets proportionally to track distance travelled
    for (const wheel of this.wheels) {
      wheel.rotation.x = wheelAngle;
    }
    // Animate 3D plug doors (0 = closed, 1 = fully open)
    const plugPop = Math.min(1, doorOpenRatio * 4.5) * 0.048;
    const slideOffset = Math.max(0, (doorOpenRatio - 0.15) / 0.85) * 0.58;
    for (const d of this.doors) {
      const baseAbsX = 1.552;
      const signX = Math.sign(d.mesh.position.x) || 1;
      d.mesh.position.x = signX * (baseAbsX + plugPop);
      d.mesh.position.z = d.closedZ + d.slideDir * slideOffset;
    }
    // Animate 3D Driver Cab Levers
    if (this.powerLeverPivot) {
      const targetRot = -(power / 5) * 0.65;
      this.powerLeverPivot.rotation.x += (targetRot - this.powerLeverPivot.rotation.x) * 0.25;
    }
    if (this.brakeLeverPivot) {
      const bVal = eb ? 6.2 : brake;
      const targetRot = -(bVal / 6) * 0.72;
      this.brakeLeverPivot.rotation.x += (targetRot - this.brakeLeverPivot.rotation.x) * 0.25;
    }
    // Update live 3D MFD screen & Passenger Cabin overhead LCD
    this.cabDisplay.update(
      speedKmh,
      limitKmh,
      power,
      brake,
      eb,
      doorStateLabel,
      nextStationName,
      distToStationMetres
    );
    this.updatePassengerLcd(nextStationName, speedKmh);
  }
}
