// Run with the offline glTF tooling from scripts/trees. Keep wheel groups,
// steering, brake calipers and both hinge axes independent of the body.
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  prune,
  weld,
  meshopt,
  textureCompress,
  simplifyPrimitive,
  join,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [input, output] = process.argv.slice(2);
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();
for (const ext of root.listExtensionsUsed()) {
  if (['KHR_materials_variants', 'KHR_materials_transmission'].includes(ext.extensionName))
    ext.dispose();
}
for (const mat of root.listMaterials()) {
  if (mat.getName() === 'Glass') {
    // Blended coated glass avoids a second full-world refraction pass.
    mat
      .setBaseColorFactor([0.16, 0.25, 0.31, 0.28])
      .setMetallicFactor(0.22)
      .setRoughnessFactor(0.12)
      .setAlphaMode('BLEND');
  }
  if (mat.getName() === 'Paint 1 Carmine')
    mat.setBaseColorFactor([0.021, 0.23, 0.225, 1]).setMetallicFactor(0.65).setName('Lagoon enamel');
}
for (const m of root.listMeshes()) m.setName('');
for (const n of root.listNodes()) {
  if (n.getName().includes('Seats') || n.getName() === 'InteriorSteeringCylinder')
    console.log(n.getName(), getBounds(n));
  if (!n.listChildren().length && !n.getName().includes('BrakePad')) n.setName('');
}
console.log('Model bounds', getBounds(root.listScenes()[0]));
await doc.transform(prune(), dedup(), weld(), join({ keepNamed: true }));
for (const mesh of root.listMeshes())
  for (const prim of mesh.listPrimitives()) {
    if (prim.getIndices()?.getCount() > 2400)
      simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0.38, error: 0.0012 });
  }
await doc.transform(
  dedup(),
  prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 88 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 15, quantizeTexcoord: 14 }),
);
await io.write(output, doc);
const primitives = root.listMeshes().flatMap((m) => m.listPrimitives());
console.log(
  'Draws',
  primitives.length,
  'Triangles',
  primitives.reduce((n, p) => n + p.getIndices().getCount() / 3, 0),
);
