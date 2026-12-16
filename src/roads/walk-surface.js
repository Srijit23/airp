// Horizontal lookup for the actual centimetre-quantized pavement. Vertical kerb
// faces and street furniture are excluded from the walkable surface index.
export function walkIndex(geometry, x0, z0, grade) {
  const vertices = geometry.attributes.position.array,
    normals = geometry.attributes.normal.array,
    kinds = geometry.attributes.surface.array,
    cells = new Map(),
    size = 8;
  for (let i = 0; i < vertices.length; i += 9) {
    if (
      kinds[i / 3] > 2 ||
      normals[i + 1] < 90 ||
      vertices[i + 1] - grade(x0 + vertices[i], z0 + vertices[i + 2]) > 0.32
    )
      continue;
    const x1 = vertices[i],
      x2 = vertices[i + 3],
      x3 = vertices[i + 6],
      z1 = vertices[i + 2],
      z2 = vertices[i + 5],
      z3 = vertices[i + 8];
    for (
      let z = Math.floor(Math.min(z1, z2, z3) / size);
      z <= Math.floor(Math.max(z1, z2, z3) / size);
      z++
    )
      for (
        let x = Math.floor(Math.min(x1, x2, x3) / size);
        x <= Math.floor(Math.max(x1, x2, x3) / size);
        x++
      ) {
        const k = z * 33 + x;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(i);
      }
  }
  return (x, z, base) => {
    x -= x0;
    z -= z0;
    const tri = cells.get(Math.floor(z / size) * 33 + Math.floor(x / size)) || [];
    let height = base;
    for (const i of tri) {
      const ax = vertices[i],
        az = vertices[i + 2],
        bx = vertices[i + 3],
        bz = vertices[i + 5],
        cx = vertices[i + 6],
        cz = vertices[i + 8];
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det,
        v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
      if (u >= -0.00001 && v >= -0.00001 && u + v <= 1.00001)
        height = Math.max(
          height,
          vertices[i + 1] * u + vertices[i + 4] * v + vertices[i + 7] * (1 - u - v),
        );
    }
    return height;
  };
}

// Retain just the narrow vertical sections of metal columns from each resident
// road mesh. Horizontal signal arms, drain covers and painted lines stay clear.
export function postIndex(geometry, x0, z0) {
  const v = geometry.attributes.position.array,
    kinds = geometry.attributes.surface.array;
  const cells = new Map();
  for (let i = 0; i < v.length; i += 9) {
    if (kinds[i / 3] !== 4) continue;
    const bottom = Math.min(v[i + 1], v[i + 4], v[i + 7]),
      top = Math.max(v[i + 1], v[i + 4], v[i + 7]);
    if (top - bottom < 1.5) continue;
    const x = x0 + v[i],
      z = z0 + v[i + 2];
    if (Math.abs(v[i + 3] - v[i]) > 0.45 || Math.abs(v[i + 5] - v[i + 2]) > 0.45) continue;
    const key = Math.floor(x / 4) + ',' + Math.floor(z / 4);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ x, z, bottom, top });
  }
  return (x, z, y, r) => {
    for (let a = Math.floor((x - r) / 4); a <= Math.floor((x + r) / 4); a++)
      for (let b = Math.floor((z - r) / 4); b <= Math.floor((z + r) / 4); b++) {
        const points = cells.get(a + ',' + b);
        if (!points) continue;
        for (const p of points)
          if (y < p.top && y + 1.7 > p.bottom && (x - p.x) ** 2 + (z - p.z) ** 2 < r * r) return true;
      }
    return false;
  };
}
