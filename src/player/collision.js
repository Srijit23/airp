// Collision queries share the existing game world's terrain, parcel and tree records.
import { showcaseTrees } from '../trees/showcase-plan.js';
import { buildingAt } from '../places/records.js';
import { shoreline } from '../world/regions.js';
import { TILE, tileAt } from '../data/world.js';
import { treeSpecies } from '../trees/species.js';
import { promenadeHeight } from '../places/promenade.js';
import { BODY_HEIGHT, BODY_RADIUS } from './physics.js';

// Squared distance from a vertical capsule's centre segment to an oriented box.
export function capsuleHitsBox(x, z, y, height, radius, box) {
  const dx = x - box.x,
    dz = z - box.z;
  const a = Math.max(0, Math.abs(dx * box.ux + dz * box.uz) - box.hx);
  const b = Math.max(0, Math.abs(dx * box.vx + dz * box.vz) - box.hz);
  const c = Math.max(0, y + radius - box.maxY, box.minY - (y + height - radius));
  return a * a + b * b + c * c < radius * radius;
}

const cellKey = (x, z) => Math.floor(x / 128) + ',' + Math.floor(z / 128);

export class CharacterWorld {
  constructor(controls, forest, places, streamer) {
    this.controls = controls;
    this.forest = forest;
    this.places = places;
    this.streamer = streamer;
    this.planted = new Map();
    this.solids = new Map();
    this.forestCells = new WeakMap();
    // Reuse actual placed-instance matrices for solid world props such as
    // fences, gate posts, benches, bins and pool rims. No second placement plan.
    const register = (part) => {
      const e = part.m.elements;
      const w = Math.hypot(e[0], e[2]),
        d = Math.hypot(e[8], e[10]);
      if (w < 0.001 || d < 0.001) return;
      const box = {
        x: e[12],
        z: e[14],
        ux: e[0] / w,
        uz: e[2] / w,
        vx: e[8] / d,
        vz: e[10] / d,
        hx: w * 0.5,
        hz: d * 0.5,
        minY: e[13] - (Math.abs(e[5]) + Math.abs(e[1]) + Math.abs(e[9])) * 0.5,
        maxY: e[13] + (Math.abs(e[5]) + Math.abs(e[1]) + Math.abs(e[9])) * 0.5,
      };
      const radius = Math.hypot(box.hx, box.hz) + BODY_RADIUS;
      for (let cx = Math.floor((box.x - radius) / 128); cx <= Math.floor((box.x + radius) / 128); cx++)
        for (
          let cz = Math.floor((box.z - radius) / 128);
          cz <= Math.floor((box.z + radius) / 128);
          cz++
        ) {
          const id = cx + ',' + cz;
          if (!this.solids.has(id)) this.solids.set(id, []);
          this.solids.get(id).push(box);
        }
    };
    this.lots = places.lots;
    this.register = register;
    this.pools = [];
    for (const t of showcaseTrees) {
      const key = cellKey(t.x, t.z);
      const species = treeSpecies.find((s) => s.id === t.species);
      if (!this.planted.has(key)) this.planted.set(key, []);
      this.planted.get(key).push({
        ...t,
        asset: t.species,
        y: this.height(t.x, t.z) - 0.6,
        height: species.dimensions.height * t.scale,
        radius: species.collision.radius * t.scale,
      });
    }
    /* Ornamental tree records are shared with the renderer. */
    // The authored ornamental trees are static, unlike the recycled render batches.
    for (const lot of places.lots) {
      if (!lot.tree) continue;
      const tree = lot.tree;
      const key = cellKey(tree.x, tree.z);
      if (!this.planted.has(key)) this.planted.set(key, []);
      this.planted.get(key).push(tree);
    }
  }

  recenter(x, z) {
    const cx = Math.floor(x / 128),
      cz = Math.floor(z / 128),
      key = cx + ',' + cz;
    if (this.activeCell === key || (Math.abs(x - this.cx) < 100 && Math.abs(z - this.cz) < 100)) return;
    this.cx = (cx + 0.5) * 128;
    this.cz = (cz + 0.5) * 128;
    this.pools.length = 0;
    this.activeCell = key;
    this.solids.clear();
    for (const lot of this.lots) {
      if (
        Math.abs(lot.b.position.x - (cx + 0.5) * 128) > 285 ||
        Math.abs(lot.b.position.z - (cz + 0.5) * 128) > 285
      )
        continue;
      if (lot.b.pool) this.pools.push(lot.b.pool);
      for (const part of lot.parts)
        if (['solid', 'hedge', 'poolTile'].includes(part.asset)) this.register(part);
    }
  }
  height(x, z) {
    return this.controls.height(x, z);
  }
  support(x, z) {
    const h = (dx, dz) => this.height(x + dx, z + dz);
    return Math.max(h(0, 0), (h(-0.23, 0) + h(0.23, 0)) * 0.5, (h(0, -0.23) + h(0, 0.23)) * 0.5);
  }
  steepAt(x, z) {
    const h = (dx, dz) => this.height(x + dx, z + dz);
    return Math.hypot(h(0.45, 0) - h(-0.45, 0), h(0, 0.45) - h(0, -0.45)) > 0.9;
  }
  dry(x, z) {
    if (z > shoreline(x) && promenadeHeight(x, z) == null) return false;
    // Pools reuse the water-plane transform from the nearby rendered parcels.
    for (const p of this.pools) {
      if (Math.abs(p.x - x) > 24 || Math.abs(p.z - z) > 24) continue;
      const c = Math.cos(p.yaw),
        s = Math.sin(p.yaw),
        dx = x - p.x,
        dz = z - p.z;
      if (
        Math.abs(c * dx - s * dz) < p.width * 0.5 + BODY_RADIUS &&
        Math.abs(s * dx + c * dz) < p.depth * 0.5 + BODY_RADIUS
      )
        return false;
    }
    return true;
  }

  blocked(x, z, footY, ignoreVehicle = false) {
    this.recenter(x, z);
    if (!ignoreVehicle && this.vehicle?.occupies(x, z, BODY_RADIUS)) return true;
    const building = buildingAt(x, z, BODY_RADIUS);
    if (
      building &&
      footY < building.position.y + building.height &&
      footY + BODY_HEIGHT > building.position.y
    )
      return true;

    // Swimming is not implemented. The boardwalk remains traversable offshore.
    if (!this.dry(x, z)) return true;

    if (this.controls.postAt?.(x, z, footY, BODY_RADIUS)) return true;
    if (this.solidProp(x, z, footY)) return true;
    if (this.forestTrunk(x, z, footY)) return true;
    if (this.plantedTree(x, z, footY)) return true;
    return false;
  }

  solidProp(x, z, footY, height = BODY_HEIGHT, radius = BODY_RADIUS) {
    for (const box of this.solids.get(cellKey(x, z)) || []) {
      if (capsuleHitsBox(x, z, footY, height, radius, box)) return true;
    }
    return false;
  }

  forestTrunk(x, z, footY) {
    const pad = BODY_RADIUS + 0.65;
    for (let tz = tileAt(z - pad); tz <= tileAt(z + pad); tz++)
      for (let tx = tileAt(x - pad); tx <= tileAt(x + pad); tx++) {
        const tile = this.forest.tiles.get(tx + ',' + tz);
        if (!tile) continue;
        const records = tile.records;
        const resolution = this.streamer.resolutionAt(tx * TILE + 1, tz * TILE + 1);
        const h = resolution === 32 ? 4 : resolution === 16 ? 3 : 2;
        let bins = this.forestCells.get(tile);
        if (!bins) {
          bins = new Map();
          for (let k = 0; k < records.length; k += 8) {
            const key = (records[k] >> 3) + 32 * (records[k + 1] >> 3);
            if (!bins.has(key)) bins.set(key, []);
            bins.get(key).push(k);
          }
          this.forestCells.set(tile, bins);
        }
        const lx = x - tx * TILE,
          lz = z - tz * TILE;
        for (
          let j = Math.max(0, Math.floor((lz - pad) / 8));
          j <= Math.min(31, Math.floor((lz + pad) / 8));
          j++
        )
          for (
            let i = Math.max(0, Math.floor((lx - pad) / 8));
            i <= Math.min(31, Math.floor((lx + pad) / 8));
            i++
          )
            for (const k of bins.get(i + 32 * j) || []) {
              const species = treeSpecies[records[k + 5]];
              if (!species) continue;
              const scale = records[k + 6];
              const radius = species.collision.radius * scale + BODY_RADIUS;
              const dx = x - tx * TILE - records[k];
              if (Math.abs(dx) >= radius) continue;
              const dz = z - tz * TILE - records[k + 1];
              if (dx * dx + dz * dz >= radius * radius) continue;
              const bottom = records[k + h];
              if (footY < bottom + species.dimensions.height * scale && footY + BODY_HEIGHT > bottom)
                return true;
            }
      }
    return false;
  }

  plantedTree(x, z, footY) {
    // Only collide with solid trunks/rocks, not soft grass, shrubs and flowers.
    const hits = (tree, size) => {
      const radius = size + BODY_RADIUS;
      return (
        (tree.x - x) ** 2 + (tree.z - z) ** 2 < radius * radius &&
        footY < tree.y + tree.height &&
        footY + BODY_HEIGHT > tree.y
      );
    };
    const cx = Math.floor(x / 128),
      cz = Math.floor(z / 128);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const id = cx + dx + ',' + (cz + dz);
        for (const tree of this.planted.get(id) || [])
          if (hits(tree, tree.radius ?? (tree.asset.includes('palm') ? 0.34 : 0.4))) return true;
        for (const tree of this.places.cells.get(id) || []) {
          if (tree.tier >= this.places.activeTiers) continue;
          if (Math.abs(tree.x - x) > 1.1 || Math.abs(tree.z - z) > 1.1) continue;
          if (
            (tree.asset === 'pine' || tree.asset === 'broadleaf') &&
            this.forest.nearReady &&
            this.forest.containsWildCrown(tree.x, tree.z)
          )
            continue;
          const radius =
            tree.asset === 'pine'
              ? 0.42
              : tree.asset === 'broadleaf'
                ? 0.38
                : tree.asset.includes('palm')
                  ? 0.33
                  : tree.asset.includes('rock')
                    ? Math.min(0.62, tree.height * 0.32)
                    : 0;
          if (radius && hits(tree, radius)) return true;
        }
      }
    return false;
  }
}
