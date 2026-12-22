import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export function createViewer(el) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    el.textContent = '此瀏覽器不支援 WebGL,無法顯示 3D 預覽';
    return { show() {}, highlight() {} };
  }
  renderer.setPixelRatio(window.devicePixelRatio);
  el.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera();
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x555566, 2.2));
  const light = new THREE.DirectionalLight(0xffffff, 1);
  camera.add(light);
  scene.add(camera);
  const group = new THREE.Group();
  const marker = new THREE.Group();
  scene.add(group, marker);
  let size = 100;
  let framed = '';

  const draw = () => renderer.render(scene, camera);
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = el;
    renderer.setSize(w, h);
    const k = size * 0.65;
    Object.assign(camera, { left: (-k * w) / h, right: (k * w) / h, top: k, bottom: -k, near: -size * 20, far: size * 20 });
    camera.updateProjectionMatrix();
    draw();
  };
  controls.addEventListener('change', draw);
  new ResizeObserver(resize).observe(el);

  return {
    show({ mesh, edges, bbox }) {
      group.traverse((o) => o.geometry?.dispose());
      group.clear();
      marker.clear();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(mesh.vertices, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
      g.setIndex(Array.from(mesh.triangles));
      group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x9fb4d1, metalness: 0.1, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
      const l = new THREE.BufferGeometry();
      l.setAttribute('position', new THREE.Float32BufferAttribute(edges.lines, 3));
      group.add(new THREE.LineSegments(l, new THREE.LineBasicMaterial({ color: 0x1d2430 })));
      const center = bbox.min.map((v, i) => (v + bbox.max[i]) / 2);
      const next = Math.hypot(...bbox.max.map((v, i) => v - bbox.min[i]));
      // 尺寸變化不大時保留使用者目前的視角
      const key = String(Math.round(Math.log2(next)));
      if (key !== framed) {
        framed = key;
        size = next;
        controls.target.set(...center);
        camera.position.set(center[0] + size, center[1] - size, center[2] + size);
      }
      controls.update();
      resize();
    },
    highlight(hole) {
      marker.clear();
      if (hole) {
        const g = new THREE.CylinderGeometry(hole.radius * 1.02, hole.radius * 1.02, hole.depth * 1.02, 32, 1, true);
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff7a00, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.55 }));
        m.position.set(...hole.start.map((v, i) => (v + hole.end[i]) / 2));
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...hole.dir));
        marker.add(m);
      }
      draw();
    },
  };
}
