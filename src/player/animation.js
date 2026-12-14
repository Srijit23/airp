import { AnimationClip, AnimationMixer, Box3, LoopOnce, Vector3 } from 'three';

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
    // No dedicated jump was shipped. Retime full skeleton samples so the
    // hands and shoulders keep animating instead of reverting to bind pose.
    const run = clips.find((c) => c.name === 'Run');
    const phase = (name, source, times, samples) => {
      const tracks = source.tracks.map((track) => {
        const curve = track.createInterpolant();
        // Keep the leading hand opposite the raised knee.
        const offset = source === run && /arm|hand|clavicle/.test(track.name) ? 1 / 3 : 0;
        const values = samples.flatMap((t) => Array.from(curve.evaluate(t + offset)));
        return new track.constructor(track.name, times, values);
      });
      const action = this.mixer.clipAction(new AnimationClip(name, times.at(-1), tracks));
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      this.actions.set(name, action);
    };
    phase('Takeoff', run, [0, 0.055, 0.11], [0.045, 0.075, 0.095]);
    phase('Air', run, [0, 0.23, 0.47, 0.61], [0.095, 0.128, 0.152, 0.186]);
    phase(
      'Land',
      sit,
      [0, 0.075, 0.16],
      [0.39, 0.46, 0.28].map((f) => f * this.seatTime),
    );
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
    if (a.loop !== LoopOnce) a.paused = false;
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
