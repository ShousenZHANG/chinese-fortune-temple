// The figures' model: Kenney's Mini Characters character-male-d (CC0), trimmed by scripts/kenney-model.mjs. Loaded
// once a page, and only with the 3D court; imported as an asset so the 3D budget in vite.config.ts counts it.
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import modelUrl from './assets/kenney-character-male-d.glb?url';

let model: Promise<GLTF> | null = null;

export function loadModel(): Promise<GLTF> {
  model ??= new GLTFLoader().loadAsync(modelUrl).catch((error: unknown) => {
    model = null; // the next court tries again
    throw error;
  });
  return model;
}
