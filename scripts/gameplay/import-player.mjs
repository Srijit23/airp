// Offline import. Use the locked tooling listed in ../trees/package.json.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, meshopt, textureCompress, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const [input, output] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder': MeshoptEncoder});
await Promise.all([MeshoptEncoder.ready,MeshoptSimplifier.ready]);
const doc = await io.read(input);
const root=doc.getRoot();
for(const node of root.listNodes())if(node.getName()==='Phone')node.dispose();
for(const clip of root.listAnimations())if(!['Idle_Standing','Walk_Relaxed','Run','Sit_Stand'].includes(clip.getName()))clip.dispose();
await doc.transform(prune(),weld());
for(const mesh of root.listMeshes())for(const prim of mesh.listPrimitives()){
  if(prim.getIndices()?.getCount()>30000)simplifyPrimitive(prim,{simplifier:MeshoptSimplifier,ratio:.66,error:.0007});
}
await doc.transform(dedup(),prune(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:87}),
  meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:15,quantizeTexcoord:14}));
await io.write(output,doc);
console.log('Triangles',root.listMeshes().flatMap(m=>m.listPrimitives()).reduce((n,p)=>n+p.getIndices().getCount()/3,0));
