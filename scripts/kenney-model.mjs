// Trims Kenney's Mini Characters 2.0 character-male-d.glb (CC0) to what the 3D court uses: the skinned body and head,
// and the idle, walk and emote-yes clips (v2 spec 3D 场景, kenney-monk-handoff/FINAL-DESIGN.md). The colour map goes
// too: src/scene3d/figure.ts recolours the figures with vertex colours, so the texture would only be a failed request.
// The output is committed as src/scene3d/assets/kenney-character-male-d.glb, next to Kenney's licence.
// Usage: node scripts/kenney-model.mjs <character-male-d.glb> <out.glb>
import { readFileSync, writeFileSync } from 'node:fs';

const KEEP = ['idle', 'walk', 'emote-yes'];
const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('usage: node scripts/kenney-model.mjs <character-male-d.glb> <out.glb>');

const glb = readFileSync(input);
if (glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(4) !== 2) throw new Error(`${input} is not a glTF 2 binary`);
const jsonLength = glb.readUInt32LE(12);
const json = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength));
const binStart = 20 + jsonLength;
const bin = glb.subarray(binStart + 8, binStart + 8 + glb.readUInt32LE(binStart));

json.animations = json.animations.filter((clip) => KEEP.includes(clip.name));
const missing = KEEP.filter((name) => !json.animations.some((clip) => clip.name === name));
if (missing.length) throw new Error(`clips not found: ${missing.join(', ')}`);
delete json.images;
delete json.textures;
delete json.samplers;
for (const material of json.materials ?? []) delete material.pbrMetallicRoughness?.baseColorTexture;

// Accessors the kept meshes, skins and clips still read; everything else is dropped and the rest renumbered.
// Tangents go as well: they only serve a normal map, and the figures have none.
const used = new Set();
for (const mesh of json.meshes) {
  for (const primitive of mesh.primitives) {
    if (primitive.targets) throw new Error('morph targets are not handled');
    delete primitive.attributes.TANGENT;
    Object.values(primitive.attributes).forEach((index) => used.add(index));
    if (primitive.indices !== undefined) used.add(primitive.indices);
  }
}
for (const skin of json.skins ?? []) if (skin.inverseBindMatrices !== undefined) used.add(skin.inverseBindMatrices);
for (const clip of json.animations) for (const sampler of clip.samplers) used.add(sampler.input).add(sampler.output);
const accessorOrder = [...used].sort((a, b) => a - b);
const accessorIndex = new Map(accessorOrder.map((old, i) => [old, i]));
if (accessorOrder.some((i) => json.accessors[i].sparse)) throw new Error('sparse accessors are not handled');

const viewOrder = [...new Set(accessorOrder.map((i) => json.accessors[i].bufferView))].sort((a, b) => a - b);
const viewIndex = new Map(viewOrder.map((old, i) => [old, i]));
const parts = [];
let length = 0;
json.bufferViews = viewOrder.map((old) => {
  const view = json.bufferViews[old];
  const pad = (4 - (length % 4)) % 4;
  if (pad) parts.push(Buffer.alloc(pad));
  length += pad;
  const start = view.byteOffset ?? 0;
  parts.push(bin.subarray(start, start + view.byteLength));
  const moved = { ...view, byteOffset: length };
  length += view.byteLength;
  return moved;
});
json.accessors = accessorOrder.map((old) => ({ ...json.accessors[old], bufferView: viewIndex.get(json.accessors[old].bufferView) }));
for (const mesh of json.meshes) {
  for (const primitive of mesh.primitives) {
    for (const key of Object.keys(primitive.attributes)) primitive.attributes[key] = accessorIndex.get(primitive.attributes[key]);
    if (primitive.indices !== undefined) primitive.indices = accessorIndex.get(primitive.indices);
  }
}
for (const skin of json.skins ?? []) if (skin.inverseBindMatrices !== undefined) skin.inverseBindMatrices = accessorIndex.get(skin.inverseBindMatrices);
for (const clip of json.animations) {
  for (const sampler of clip.samplers) {
    sampler.input = accessorIndex.get(sampler.input);
    sampler.output = accessorIndex.get(sampler.output);
  }
}
json.buffers = [{ byteLength: length }];

const chunk = (bytes, type, fill) => {
  const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4, fill);
  bytes.copy(padded);
  const header = Buffer.alloc(8);
  header.writeUInt32LE(padded.length, 0);
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, padded]);
};
const body = Buffer.concat([chunk(Buffer.from(JSON.stringify(json)), 'JSON', 0x20), chunk(Buffer.concat(parts), 'BIN\0', 0)]);
const header = Buffer.alloc(12);
header.write('glTF', 0, 'ascii');
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + body.length, 8);
writeFileSync(output, Buffer.concat([header, body]));
console.log(`kenney-model: ${json.animations.map((clip) => clip.name).join(', ')}; ${accessorOrder.length} accessors, ${12 + body.length} bytes`);
