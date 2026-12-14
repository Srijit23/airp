import { AnimationClip, AnimationMixer, Box3, QuaternionKeyframeTrack, Vector3 } from 'three';

// Sample the licensed sit/stand performance on its original rig. The first
// half supplies entry, the reverse supplies exit, and its middle pose is seated.
export class PlayerAnimation {
  constructor(model, clips) {
    this.model = model;
    this.mixer = new AnimationMixer(model);
    // Both feet on this rig are independent IK targets. Measure each rest
    // length before the mixer starts driving them.
    this.legs = ['l', 'r'].map((side) => {
      const calf = model.getObjectByName('calf_' + side),
        foot = model.getObjectByName('foot_' + side);
      const rest = calf.worldToLocal(foot.getWorldPosition(new Vector3()));
      return { calf, foot, rest, target: new Vector3() };
    });
    this.actions = new Map(clips.map((c) => [c.name, this.mixer.clipAction(c)]));
    const sit = clips.find((c) => c.name === 'Sit_Stand');
    this.seatTime = sit.duration * 0.5;
    this.play('Idle_Standing', 0);
    this.mixer.update(0);
    model.updateMatrixWorld(true);
    model.traverse((n) => n.skeleton?.update());
    const box = new Box3().setFromObject(model, true);
    const size = box.getSize(new Vector3()),
      scale = 1.7 / size.y;
    model.scale.multiplyScalar(scale);
    model.position.y -= box.min.y * scale;
    // Additional joint-keyed clips use the same rig and rest orientation as idle.
    const pose = (name, angles) => {
      const tracks = [];
      for (const [boneName, angle] of Object.entries(angles)) {
        const bone = model.getObjectByName(boneName);
        if (!bone) continue;
        const rest = bone.quaternion.clone();
        bone.rotateX(angle);
        const q = bone.quaternion.toArray();
        bone.quaternion.copy(rest);
        tracks.push(new QuaternionKeyframeTrack(boneName + '.quaternion', [0, 0.45], [...q, ...q]));
      }
      this.actions.set(name, this.mixer.clipAction(new AnimationClip(name, 0.45, tracks)));
    };
    pose('Takeoff', { thigh_l: -0.25, thigh_r: -0.22, calf_l: 0.42, calf_r: 0.43 });
    pose('Air', { thigh_l: -0.52, thigh_r: -0.26, calf_l: 0.72, calf_r: 0.52, spine_01: 0.08 });
    pose('Land', { thigh_l: -0.36, thigh_r: -0.36, calf_l: 0.6, calf_r: 0.6, spine_01: 0.12 });
  }
  play(name, fade = 0.16, rate = 1) {
    const a = this.actions.get(name);
    if (this.current !== a) {
      const prior = this.current;
      a.reset().setEffectiveWeight(1).play();
      if (prior) prior.crossFadeTo(a, fade, false);
      this.current = a;
      this.name = name;
    }
    a.paused = false;
    a.setEffectiveTimeScale(rate);
  }
  seat(progress, dt) {
    this.play('Sit_Stand', 0.14);
    this.current.time = this.seatTime * progress;
    this.current.paused = true;
    this.mixer.update(dt);
  }
  followAnkles() {
    for (const { calf, foot, rest, target } of this.legs) {
      calf.localToWorld(target.copy(rest));
      foot.position.copy(foot.parent.worldToLocal(target));
    }
  }
  update(dt) {
    this.mixer.update(dt);
    if (this.name === 'Takeoff' || this.name === 'Air' || this.name === 'Land') this.followAnkles();
  }
  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}
