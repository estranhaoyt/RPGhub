// Vista 3D do mesmo mapa (three.js). Botão esquerdo = ferramenta, direito = rodar, roda = zoom.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { objectDef, terrainByCode } from '../../core/mapmaker/catalog';
import { hashString } from '../../core/mapmaker/colors';
import type { MapObject, MapProject, Pt } from '../../core/mapmaker/model';
import { drawTerrain } from './render2d';

export type StrokePhase = 'down' | 'move' | 'up';

const mat = (color: THREE.ColorRepresentation, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });

function build(o: MapObject, ground: number): THREE.Object3D {
  const def = objectDef(o.type);
  const g = new THREE.Group();
  const s = (def?.size ?? 1) * o.scale;
  const v = hashString(o.id);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.y = y;
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  switch (o.type) {
    case 'tree':
      add(new THREE.CylinderGeometry(s * 0.07, s * 0.1, s * 0.5, 6), mat('#6b4a2b'), s * 0.25);
      add(new THREE.IcosahedronGeometry(s * 0.42, 0), mat(new THREE.Color().setHSL(0.27 + v * 0.06, 0.45, 0.28 + v * 0.08)), s * 0.75);
      break;
    case 'pine':
      add(new THREE.CylinderGeometry(s * 0.05, s * 0.07, s * 0.3, 6), mat('#5b3d1f'), s * 0.15);
      for (let k = 0; k < 3; k++) add(new THREE.ConeGeometry(s * (0.38 - k * 0.09), s * 0.5, 7), mat(new THREE.Color().setHSL(0.4, 0.4, 0.2 + k * 0.04)), s * (0.45 + k * 0.28));
      break;
    case 'bush':
      add(new THREE.IcosahedronGeometry(s * 0.45, 0), mat(new THREE.Color().setHSL(0.25 + v * 0.08, 0.42, 0.3)), s * 0.3);
      break;
    case 'flowers':
      for (let k = 0; k < 5; k++) {
        const m = add(new THREE.SphereGeometry(s * 0.12, 6, 4), mat(['#e8658a', '#f2d24b', '#ffffff', '#a78bfa', '#f59e42'][k]!), s * 0.15);
        m.position.x = Math.cos(k * 1.26) * s * 0.35;
        m.position.z = Math.sin(k * 1.26) * s * 0.35;
      }
      break;
    case 'mushrooms':
      add(new THREE.CylinderGeometry(s * 0.1, s * 0.12, s * 0.4, 6), mat('#eee'), s * 0.2);
      add(new THREE.SphereGeometry(s * 0.4, 8, 5, 0, 7, 0, 1.5), mat('#c0392b'), s * 0.4);
      break;
    case 'log': {
      const m = add(new THREE.CylinderGeometry(s * 0.13, s * 0.13, s, 8), mat('#7a5230'), s * 0.13);
      m.rotation.z = Math.PI / 2;
      break;
    }
    case 'rock':
    case 'boulder':
      add(new THREE.DodecahedronGeometry(s * 0.5, 0), mat(new THREE.Color().setHSL(0.6, 0.04, 0.45 + v * 0.1)), s * 0.25).scale.y = 0.7;
      break;
    case 'barrel':
      add(new THREE.CylinderGeometry(s * 0.4, s * 0.4, s * 0.9, 10), mat('#8a5a2b'), s * 0.45);
      break;
    case 'crate':
      add(new THREE.BoxGeometry(s, s, s), mat('#a97a4c'), s * 0.5);
      break;
    case 'tent':
      add(new THREE.ConeGeometry(s * 0.6, s * 0.7, 4), mat('#d9c9a3'), s * 0.35).rotation.y = Math.PI / 4;
      break;
    case 'campfire':
      add(new THREE.CylinderGeometry(s * 0.45, s * 0.5, s * 0.12, 8), mat('#555'), s * 0.06);
      add(new THREE.ConeGeometry(s * 0.25, s * 0.5, 6), new THREE.MeshBasicMaterial({ color: '#ffa94d' }), s * 0.35);
      break;
    case 'bridge':
      add(new THREE.BoxGeometry(s, s * 0.06, s * 0.35), mat('#9a6b3b'), s * 0.03);
      break;
    default:
      add(new THREE.SphereGeometry(s * 0.4, 8, 6), mat('#999'), s * 0.4);
  }
  g.position.set(o.x, ground, o.y);
  g.rotation.y = (-o.rot * Math.PI) / 180;
  return g;
}

const cellH = (p: MapProject, x: number, y: number): number => {
  const cx = Math.min(p.width - 1, Math.max(0, x));
  const cy = Math.min(p.height - 1, Math.max(0, y));
  const i = cy * p.width + cx;
  const t = terrainByCode(p.ground[i]!);
  return p.elevation[i]! - (t.depth ?? 0);
};

/** Altura do terreno no ponto (em células). */
export function heightAt(p: MapProject, x: number, y: number): number {
  return cellH(p, Math.floor(x), Math.floor(y));
}

export function View3D({ project, onStroke, active }: { project: MapProject; onStroke: (pt: Pt, phase: StrokePhase) => void; active: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ update: (p: MapProject) => void } | null>(null);
  const strokeRef = useRef(onStroke);
  strokeRef.current = onStroke;
  const latest = useRef(project);
  latest.current = project;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      el.textContent = 'O teu sistema não suporta a vista 3D (WebGL indisponível).';
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#9ec9e8');
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 800);
    const p0 = latest.current;
    camera.position.set(p0.width / 2, Math.max(p0.width, p0.height) * 0.75, p0.height * 1.1);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(p0.width / 2, 0, p0.height / 2);
    controls.mouseButtons = { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.update();
    scene.add(new THREE.HemisphereLight('#ffffff', '#5a6b4a', 0.85));
    const sun = new THREE.DirectionalLight('#fff4d6', 1.1);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    scene.add(sun, sun.target);

    const content = new THREE.Group();
    scene.add(content);
    let terrain: THREE.Mesh | null = null;
    let texture: THREE.CanvasTexture | null = null;
    let raf = 0;

    const clear = () => {
      content.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mm = m.material as THREE.Material | THREE.Material[];
          (Array.isArray(mm) ? mm : [mm]).forEach((x) => x.dispose());
        }
      });
      content.clear();
      texture?.dispose();
    };

    const update = (p: MapProject) => {
      clear();
      const cv = document.createElement('canvas');
      const ppc = Math.max(4, Math.min(12, Math.floor(2048 / Math.max(p.width, p.height))));
      cv.width = p.width * ppc;
      cv.height = p.height * ppc;
      drawTerrain(cv.getContext('2d')!, p, ppc);
      texture = new THREE.CanvasTexture(cv);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      const geo = new THREE.PlaneGeometry(p.width, p.height, p.width, p.height);
      geo.rotateX(-Math.PI / 2);
      geo.translate(p.width / 2, 0, p.height / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let j = 0; j <= p.height; j++) {
        for (let i = 0; i <= p.width; i++) {
          const h = (cellH(p, i - 1, j - 1) + cellH(p, i, j - 1) + cellH(p, i - 1, j) + cellH(p, i, j)) / 4;
          pos.setY(j * (p.width + 1) + i, h);
        }
      }
      geo.computeVertexNormals();
      terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: texture, roughness: 1 }));
      terrain.receiveShadow = true;
      content.add(terrain);
      const water = new THREE.Mesh(new THREE.PlaneGeometry(p.width, p.height).rotateX(-Math.PI / 2).translate(p.width / 2, -0.06, p.height / 2), new THREE.MeshStandardMaterial({ color: '#3f88c8', transparent: true, opacity: 0.35, roughness: 0.2 }));
      content.add(water);
      for (const o of p.objects) content.add(build(o, heightAt(p, o.x, o.y) + 0.02));
      sun.position.set(p.width * 0.8, Math.max(p.width, p.height), p.height * 0.2);
      sun.target.position.set(p.width / 2, 0, p.height / 2);
      const half = Math.max(p.width, p.height) * 0.7;
      Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: half * 6 });
      sun.shadow.camera.updateProjectionMatrix();
    };
    api.current = { update };
    update(latest.current);

    const size = () => {
      const w = Math.max(1, el.clientWidth);
      const h = Math.max(1, el.clientHeight);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    const loop = () => {
      raf = requestAnimationFrame(loop);
      renderer.render(scene, camera);
    };
    loop();

    // Ferramenta: raio do cursor contra o terreno.
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let down = false;
    const pick = (e: PointerEvent): Pt | null => {
      if (!terrain) return null;
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObject(terrain)[0];
      return hit ? { x: hit.point.x, y: hit.point.z } : null;
    };
    const dom = renderer.domElement;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const pt = pick(e);
      if (!pt) return;
      down = true;
      dom.setPointerCapture(e.pointerId);
      strokeRef.current(pt, 'down');
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const pt = pick(e);
      if (pt) strokeRef.current(pt, 'move');
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      down = false;
      const pt = pick(e) ?? { x: 0, y: 0 };
      strokeRef.current(pt, 'up');
    };
    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerup', onUp);
      controls.dispose();
      clear();
      renderer.dispose();
      dom.remove();
      api.current = null;
    };
  }, []);

  // Reconstrói quando o mapa muda (no máximo uma vez por frame).
  useEffect(() => {
    const id = requestAnimationFrame(() => api.current?.update(project));
    return () => cancelAnimationFrame(id);
  }, [project]);

  return <div ref={host} className={`mm-3d${active ? '' : ' hidden'}`} data-testid="mm-3d" />;
}
