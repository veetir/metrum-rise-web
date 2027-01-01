// SPDX-License-Identifier: GPL-3.0-or-later
/** The water a driven wheel throws aside in a puddle, and its sound. */
import type * as THREE from 'three/webgpu';
import type { Drive } from '../drive/drive.ts';
import { puddle, type Street } from '../world/puddles.ts';
import { noiseTexture } from './noise';
import { CLOT, DROP, MIST, Spray } from './spray';

/** Things thrown a second by one wheel in a full puddle, the longest they fly, and the least time between two sounds. */
const MANY = 1500, FLIES = 1.6, REST = 0.3, LOOK = 0.15;
/** Its sound is this much of the game's own level, 10 dB less: to the ear about half as loud. */
const QUIET = 0.32;
const some = Math.random;

export class Splash {
  private readonly spray = new Spray(); readonly group = this.spray.group;
  private readonly noise = noiseTexture().image as unknown as { data: Uint8Array; width: number }; private street: Street | undefined;
  private left = 0; private looked = 0; private rest = 0; private owed = 0; private wet = 0; private readonly play: (id: string, level: number) => void; private readonly road: (x: number, z: number) => Street | undefined;
  constructor(road: (x: number, z: number) => Street | undefined, play: (id: string, level: number) => void) { this.road = road; this.play = play; }

  follow(seconds: number, drive: Drive, pools: number, camera: THREE.Camera): void {
    this.left -= seconds; this.looked -= seconds; this.rest -= seconds;
    const { car, riding: { scooter } } = drive, small = drive.by === 'scooter', by = small ? scooter : car, pace = Math.abs(by.speed), way = small ? scooter.heading : car.travel, sign = Math.sign(by.speed);
    if (pools > 0 && drive.on && (small || drive.by === 'car') && !by.airborne && pace > 0.25) {
      if (this.looked <= 0) { this.looked = LOOK; this.street = this.road(by.x, by.z); }
      const { street } = this; if (street) this.wheels(seconds, small, by, small ? 0 : car.track / 2, small ? 0.45 : car.front, small ? 0.45 : car.rear, -Math.sin(way) * sign, -Math.cos(way) * sign, pace, pools, street);
    }
    this.group.visible = this.left > 0; if (this.left > -0.1) this.spray.done(camera, 0, 0);
  }

  private wheels(seconds: number, small: boolean, { x, y, z, heading }: { x: number; y: number; z: number; heading: number }, wide: number, front: number, rear: number, ax: number, az: number, pace: number, pools: number, street: Street): void {
    const fx = -Math.sin(heading), fz = -Math.cos(heading), push = Math.min(pace / 11.11, 1.45) * (small ? 0.5 : 1); let most = 0; this.owed = Math.min(this.owed + seconds * MANY, 120); const many = Math.floor(this.owed); this.owed -= many;
    for (let w = 0; w < (small ? 2 : 4); w++) {
      const along = w < 2 && !(small && w) ? front : -rear, side = w % 2 ? 1 : -1, px = x + fx * along - fz * wide * side, pz = z + fz * along + fx * wide * side, deep = puddle(this.noise.data, this.noise.width, px, pz, pools, street);
      if (deep < 0.05) continue;
      const by = Math.sqrt(deep) * push; most = Math.max(most, by);
      for (let i = 0; i < many * Math.min(by, 1); i++) {
        // It fans out to the wheel's own side, on two wheels to both.
        const to = small ? (some() < 0.5 ? 1 : -1) : side, out = (2.1 + 2.6 * by) * (0.5 + some() * 0.66), up = (0.38 + 2.8 * by) * (0.35 + some() * 0.7), on = pace * (0.04 + some() * 0.14), ago = some() * seconds, back = ago * pace;
        const vx = -fz * to * out + ax * on, vz = fx * to * out + az * on, kind = some();
        if (kind < 0.80) this.spray.throw(DROP, px - ax * back, y + 0.03, pz - az * back, vx, up * 1.15, vz, 0.004 + some() ** 4 * 0.010, 0.03, ago);
        else if (kind < 0.975) this.spray.throw(CLOT, px - ax * back, y + 0.03, pz - az * back, vx, up * 0.8, vz, 0.012 + some() ** 2 * 0.035, 0.03, ago);
        else this.spray.throw(MIST, px - ax * back, y + 0.22, pz - az * back, vx * 0.6, up * 0.4, vz * 0.6, 0.12 + some() * 0.16, 0.2, ago);
      }
    }
    if (most > 0.05) this.left = FLIES;
    if (most > 0.12 && this.wet <= 0.05 && this.rest <= 0) { this.rest = REST; this.play(small ? 'world.drive.puddle_scooter' : 'world.drive.puddle_car', QUIET * Math.sqrt(Math.min(most, 1))); }
    this.wet = most;
  }
}
