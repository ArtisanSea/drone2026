"use strict";

const canvas = document.querySelector("#flight-view");
const stage = document.querySelector("#stage");
const context = canvas.getContext("2d");
const action = document.querySelector("#takeoff");
const status = document.querySelector("#status");
const hint = document.querySelector("#hint");
const controlButtons = [...document.querySelectorAll("[data-key]")];
const controlKeys = new Set(controlButtons.map(button => button.dataset.key));
const keyboard = new Set();
const pointers = new Map();
const restingFlight = { x: 0, z: 0, height: 0, yaw: 0, vx: 0, vy: 0, vz: 0, yawRate: 0, pitch: 0, roll: 0, rotorSpeed: 0, rotorAngle: 0 };
const state = { ...restingFlight, phase: "ready" };
const tau = Math.PI * 2;
const gravity = 9.81;
const hoverHeight = 1.35;
const flightArea = { minX: -32, maxX: 32, minZ: -42, maxZ: 26 };
const maxAltitude = 10;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const approach = (value, target, change) => value + clamp(target - value, -change, change);
const damp = (value, target, rate, dt) => target + (value - target) * Math.exp(-rate * dt);
let controlPulse;
const boxes = [
  { x: 0, y: .24, z: 0, w: 1.28, h: .35, d: 2.12, color: "#232b50" },
  { x: 0, y: .46, z: -.06, w: 1.16, h: .18, d: 1.93, color: "#b7b7ff" },
  { x: 0, y: .55, z: -.08, w: .76, h: .09, d: 1.57, color: "#7772fa" },
  { x: 0, y: .22, z: -1.15, w: .57, h: .28, d: .33, color: "#303956" },
  { x: 0, y: .23, z: -1.33, w: .23, h: .15, d: .06, color: "#6de3fb" },
  { x: 0, y: .59, z: -.61, w: .15, h: .035, d: .35, color: "#e9edff" },
  { x: 0, y: .61, z: .66, w: .34, h: .028, d: .09, color: "#74ffe0" },
];
for (const x of [-1, 1]) {
  boxes.push({ x: x * .44, y: .07, z: .12, w: .14, h: .13, d: 1.42, color: "#353d62" });
  for (const z of [-1, 1]) {
    boxes.push(
      { x: x * 1.01, y: .25, z: z * .69, w: 1.63, h: .18, d: .25, angle: x * z * .53, color: "#5961a1" },
      { x: x * 1.73, y: .31, z: z * 1.1, w: .41, h: .32, d: .41, color: "#363d73" },
      { x: x * 1.73, y: .51, z: z * 1.1, w: .23, h: .12, d: .23, color: z < 0 ? "#50dcc6" : "#817bff" },
      { x: x * 1.73, y: .59, z: z * 1.1, w: 1.46, h: .045, d: .17, angle: x * z * .52, rotor: true, direction: x * z, color: "#535b8c" }
    );
  }
}

const eye = { x: .42, y: .29, z: 1 };
const horizontal = Math.hypot(eye.x, eye.z);
const distance = Math.hypot(eye.x, eye.y, eye.z);
const startingDistance = 17.5;
const frameCenter = .66;
const aircraftScale = .72;
const landscape = document.createElement("canvas");
const scenery = landscape.getContext("2d");
const cameraFocus = { x: 0, y: 0, z: 0, distance: startingDistance };
let paintedFocus;
let width, height, focalLength, threeView;

const viewX = (x, z) => (eye.z * x - eye.x * z) / horizontal;
const viewZ = (x, z) => (eye.x * x + eye.z * z) / horizontal;
const worldX = (x, z) => (eye.z * x + eye.x * z) / horizontal;
const worldZ = (x, z) => (eye.z * z - eye.x * x) / horizontal;

function projectView(x, y, z) {
  const dy = y - cameraFocus.y;
  const dz = z - cameraFocus.z;
  const depth = cameraFocus.distance - (eye.y * dy + horizontal * dz) / distance;
  const perspective = focalLength / depth;
  return [
    width / 2 + (x - cameraFocus.x) * perspective,
    height * frameCenter + (eye.y * dz - horizontal * dy) / distance * perspective,
    depth
  ];
}

function project(x, y, z) {
  return projectView(viewX(x, z), y, viewZ(x, z));
}

function polygon(points, color, target = scenery) {
  target.beginPath();
  points.forEach(([x, y], i) => i ? target.lineTo(x, y) : target.moveTo(x, y));
  target.closePath();
  target.fillStyle = color;
  target.fill();
}

function groundShape(points, style, fill = false) {
  scenery.beginPath();
  points.forEach(([x, z], i) => {
    const [px, py] = project(x, 0, z);
    if (i) scenery.lineTo(px, py);
    else scenery.moveTo(px, py);
  });
  if (fill) {
    scenery.fillStyle = style;
    scenery.fill();
  } else {
    scenery.strokeStyle = style;
    scenery.stroke();
  }
}

function ring(x, z, radius) {
  return Array.from({ length: 65 }, (_, i) => {
    const angle = i / 64 * tau;
    return [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
  });
}

function drawLandingPad() {
  const [x, y, depth] = project(0, 0, 0);
  const radius = focalLength * 3.2 / depth;
  if (depth < 5 || x + radius < 0 || x - radius > width || y + radius < 0 || y - radius > height) return;
  groundShape(ring(0, 0, 3.1), "#43534154", true);
  groundShape(ring(0, 0, 2.85), "#3d494c", true);
  groundShape(ring(0, 0, 2.58), "#58666a", true);
  scenery.lineWidth = 2;
  groundShape(ring(0, 0, 2.36), "#f1d58e");
  scenery.lineWidth = 1;
  for (const x of [-1, 1]) {
    groundShape([[x*.65, -1.08], [x*.4, -1.08], [x*.4, 1.08], [x*.65, 1.08]], "#f4f4e7", true);
  }
  groundShape([[-.65, -.15], [.65, -.15], [.65, .15], [-.65, .15]], "#f4f4e7", true);
}

const terrainStep = 4;

function heightSample(x, z) {
  const slope = clamp((Math.hypot(x, z) - 6) / 18, 0, 1);
  return slope * (2.6 * Math.sin(z * .08) + 2.2 * Math.sin(x * .09 + z * .045) + .8 * Math.cos(x * .21 - z * .1));
}

function terrainHeight(x, z) {
  const x0 = Math.floor(x / terrainStep) * terrainStep;
  const z0 = Math.floor(z / terrainStep) * terrainStep;
  const u = (x - x0) / terrainStep;
  const v = (z - z0) / terrainStep;
  const near = heightSample(x0, z0);
  const far = heightSample(x0 + terrainStep, z0 + terrainStep);
  // Use the diagonal of the rendered mesh, so takeoff and touchdown line up with the ground.
  if (u >= v) {
    const edge = heightSample(x0 + terrainStep, z0);
    return near + u * (edge - near) + v * (far - edge);
  }
  const edge = heightSample(x0, z0 + terrainStep);
  return near + v * (edge - near) + u * (far - edge);
}

function groundHeight(x, z) {
  return terrainHeight(viewX(x, z), viewZ(x, z));
}

function terrainPoint(x, z, elevation = 0) {
  return projectView(x, terrainHeight(x, z) + elevation, z);
}

function trailCenter(z) {
  return -10 - .15 * z + 7 * Math.sin(z * .065);
}

const random = (() => {
  let seed = 45;
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
})();

const trees = Array.from({ length: 440 }, () => ({
  x: (random() - .5) * 170,
  z: -124 + random() * 178,
  size: 1.25 + random() * 4.1,
  shade: Math.floor(random() * 4)
})).filter(({ x, z }) => {
  const wx = worldX(x, z);
  const wz = worldZ(x, z);
  return Math.abs(x - trailCenter(z)) > 1.7 && (
    wx < flightArea.minX - 2 || wx > flightArea.maxX + 2 || wz < flightArea.minZ - 2 || wz > flightArea.maxZ + 2
  );
}).sort((a, b) => a.z - b.z);

const grass = Array.from({ length: 1250 }, (_, i) => ({
  x: (random() - .5) * 110,
  z: -58 + random() * 104,
  size: .07 + random() * .18,
  color: i % 5 === 0 ? "#d1cf825e" : "#3449283b"
})).filter(({ x, z }) => Math.hypot(x, z) >= 3.2 && Math.abs(x - trailCenter(z)) >= .78);

function drawSky() {
  const sky = scenery.createLinearGradient(0, 0, width * .17, height * .62);
  sky.addColorStop(0, "#8ebbd5");
  sky.addColorStop(.6, "#cfdfdc");
  sky.addColorStop(1, "#f8e8c6");
  scenery.fillStyle = sky;
  scenery.fillRect(0, 0, width, height);

  const sunlight = scenery.createRadialGradient(width * .23, height * .2, 0, width * .23, height * .2, height * .48);
  sunlight.addColorStop(0, "#fff2c5c0");
  sunlight.addColorStop(1, "#fff2c500");
  scenery.fillStyle = sunlight;
  scenery.fillRect(0, 0, width, height);
  const horizon = projectView(cameraFocus.x, cameraFocus.y, cameraFocus.z - 2000)[1];
  for (const [level, color] of ["#a5b9bc", "#829fa5", "#63878a"].entries()) {
    const ridge = [[0, height]];
    for (let i = 0; i <= 64; i++) {
      const t = i / 64 + cameraFocus.x * (.001 + level * .00035);
      const peaks = Math.pow(Math.abs(Math.sin(t * (8 + level * 2) + level * 1.8)), 1.25);
      const profile = -.035 + level * .052 - .14 * peaks + .024 * Math.sin(t * 29 + level) + .009 * Math.sin(t * 113);
      ridge.push([i / 64 * width, horizon + profile * height]);
    }
    ridge.push([width, height]);
    polygon(ridge, color);
  }
}

function drawTerrain() {
  const firstRow = Math.floor((cameraFocus.z - 112) / terrainStep) * terrainStep;
  const lastRow = cameraFocus.z + (cameraFocus.distance - 1.7) * distance / horizontal;
  for (let z = firstRow; z < lastRow; z += terrainStep) {
    const front = Math.min(z + terrainStep, lastRow);
    const frustumWidth = width / focalLength * (cameraFocus.distance + cameraFocus.z - z);
    const firstColumn = Math.floor((cameraFocus.x - frustumWidth / 2) / terrainStep) * terrainStep - terrainStep;
    const lastColumn = cameraFocus.x + frustumWidth / 2 + terrainStep * 2;
    const fog = clamp((cameraFocus.z - z) / 105, 0, 1);
    for (let x = firstColumn; x <= lastColumn; x += terrainStep) {
      const right = x + terrainStep;
      const backLeft = terrainPoint(x, z);
      const backRight = terrainPoint(right, z);
      const frontRight = terrainPoint(right, front);
      const frontLeft = terrainPoint(x, front);
      if (Math.min(backLeft[2], backRight[2], frontLeft[2], frontRight[2]) < .5) continue;
      const shade = Math.sin(x * .16 + z * .23) * 3 + 2 * Math.cos(x * .51 - z * .34);
      const hue = 89 + fog * 62;
      const saturation = 27 - fog * 13;
      const light = 38 + shade + fog * 17;
      // The last visible row can end within a cell. Its triangulation follows the same diagonal.
      const diagonal = front === z + terrainStep ? frontRight : terrainPoint(x + front - z, front);
      polygon([backLeft, backRight, frontRight, diagonal], `hsl(${hue} ${saturation}% ${light}%)`);
      polygon([backLeft, diagonal, frontLeft], `hsl(${hue} ${saturation}% ${light - 1.2}%)`);
    }
  }
}

function drawTrail() {
  for (let z = Math.max(-124, Math.floor(cameraFocus.z - 72)); z < cameraFocus.z + cameraFocus.distance - 3; z++) {
    const edge = (position, offset) => terrainPoint(trailCenter(position) + offset, position, .023);
    const corners = [edge(z, -.63), edge(z, .63), edge(z + 1, .63), edge(z + 1, -.63)];
    if (corners.every(point => point[2] > 1)) {
      polygon(corners, z < cameraFocus.z - 24 ? "#a5a28a" : "#b9ab85");
    }
  }
}

function drawVegetation() {
  for (const { x, z, size, color } of grass) {
    if (Math.abs(x - cameraFocus.x) > 30 || z < cameraFocus.z - 30 || z > cameraFocus.z + cameraFocus.distance - 3) continue;
    const [px, py, depth] = terrainPoint(x, z);
    if (depth < 1 || px < -8 || px > width + 8 || py < 0 || py > height + 8) continue;
    polygon([terrainPoint(x - .07, z), terrainPoint(x + .05, z), terrainPoint(x + .06, z, size)], color);
  }

  for (const { x, z, size, shade } of trees) {
    if (z > cameraFocus.z + cameraFocus.distance - 5 || z < cameraFocus.z - 95) continue;
    const [px, py, depth] = terrainPoint(x, z);
    const [topX, top] = terrainPoint(x, z, size);
    const treeHeight = py - top;
    const spread = treeHeight * .25;
    if (depth < 3 || px + treeHeight < 0 || px - treeHeight > width || top > height) continue;
    polygon([[px - spread * .3, py], [px + spread * .14, py - treeHeight * .06], [px + spread * 2.4, py - treeHeight * .14], [px + spread * 2, py]], "#283e352f");
    scenery.fillStyle = "#635744";
    scenery.fillRect(px - spread * .11, py - treeHeight * .37, spread * .22, treeHeight * .37);
    for (let tier = 2; tier >= 0; tier--) {
      const center = topX + (px - topX) * tier * .17;
      const peak = top + treeHeight * .17 * tier;
      const base = peak + treeHeight * (.5 - tier * .017);
      const branch = spread * (.7 + tier * .19);
      const color = (z < cameraFocus.z - 40 ? 42 : 29) + shade * 2 + tier;
      polygon([[center, peak], [center - branch, base], [center, base - treeHeight * .035]], `hsl(143 19% ${color + 8}%)`);
      polygon([[center, peak], [center, base - treeHeight * .035], [center + branch, base]], `hsl(152 22% ${color}%)`);
    }
  }
}

function paintLandscape() {
  if (paintedFocus && Object.keys(cameraFocus).every(key => Math.abs(cameraFocus[key] - paintedFocus[key]) < .018)) return;
  paintedFocus = { ...cameraFocus };
  drawSky();
  drawTerrain();
  drawTrail();
  drawVegetation();
  drawLandingPad();
}

function drawGround(clearance) {
  paintLandscape();
  context.drawImage(landscape, 0, 0, width, height);
  const shadowX = state.x + clearance * .46;
  const shadowZ = state.z - clearance * .28;
  const [x, y, depth] = project(shadowX, groundHeight(shadowX, shadowZ), shadowZ);
  context.save();
  context.translate(x, y);
  context.scale(1, .27);
  const radius = focalLength / depth * (1.64 + clearance * .19);
  const shadow = context.createRadialGradient(0, 0, 0, 0, 0, radius);
  shadow.addColorStop(0, `rgba(21, 30, 29, ${.46 / (1 + clearance * .34)})`);
  shadow.addColorStop(1, "rgba(21, 30, 29, 0)");
  context.fillStyle = shadow;
  context.fillRect(-radius, -radius, radius * 2, radius * 2);
  context.restore();
}

const faces = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
function aircraftAttitude(clearance) {
  const contact = clamp(1 - clearance / .6, 0, 1);
  if (!contact) return { pitch: state.pitch, roll: state.roll };
  const forwardX = Math.sin(state.yaw) * .7;
  const forwardZ = -Math.cos(state.yaw) * .7;
  const [x, z] = [state.x, state.z];
  const pitch = Math.atan2(groundHeight(x + forwardX, z + forwardZ) - groundHeight(x - forwardX, z - forwardZ), 1.4);
  const roll = Math.atan2(groundHeight(x - forwardZ, z + forwardX) - groundHeight(x + forwardZ, z - forwardX), 1.4);
  return {
    pitch: state.pitch + (pitch - state.pitch) * contact,
    roll: state.roll + (roll - state.roll) * contact
  };
}

function drawDrone({ pitch, roll }) {
  const polygons = [];
  const cos = Math.cos(state.yaw);
  const sin = Math.sin(state.yaw);
  const pitchCos = Math.cos(pitch);
  const pitchSin = Math.sin(pitch);
  const rollCos = Math.cos(roll);
  const rollSin = Math.sin(roll);
  for (const box of boxes) {
    const angle = (box.angle || 0) + (box.rotor ? box.direction * state.rotorAngle : 0);
    const boxCos = Math.cos(angle);
    const boxSin = Math.sin(angle);
    const points = Array.from({ length: 8 }, (_, i) => {
      const dx = (i & 4 ? .5 : -.5) * box.w;
      const dz = (i & 1 ? .5 : -.5) * box.d;
      const x = box.x + dx * boxCos + dz * boxSin;
      const y = box.y + (i & 2 ? .5 : -.5) * box.h;
      const z = box.z + dz * boxCos - dx * boxSin;
      const rolledX = x * rollCos - y * rollSin;
      const rolledY = x * rollSin + y * rollCos;
      const pitchedY = rolledY * pitchCos - z * pitchSin;
      const pitchedZ = rolledY * pitchSin + z * pitchCos;
      return project(
        state.x + aircraftScale * (rolledX * cos - pitchedZ * sin),
        state.height + aircraftScale * pitchedY,
        state.z + aircraftScale * (pitchedZ * cos + rolledX * sin)
      );
    });
    faces.forEach((face, index) => {
      const vertices = face.map(i => points[i]);
      polygons.push({ vertices, depth: vertices.reduce((sum, p) => sum + p[2], 0) / 4, color: box.color, shade: [.24, .13, .22, -.12, .15, .27][index] });
    });
  }
  polygons.sort((a, b) => b.depth - a.depth);
  for (const face of polygons) {
    polygon(face.vertices, face.color, context);
    polygon(face.vertices, face.shade > 0 ? `rgba(15,23,61,${face.shade})` : "rgba(255,255,255,.12)", context);
  }
}

async function enableThree() {
  try {
    const three = await import("https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js");
    const renderer = new three.WebGLRenderer({ alpha: true, antialias: true });
    const scene = new three.Scene();
    const camera = new three.PerspectiveCamera();
    const drone = new three.Group();
    const rotors = [];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.className = "three-view";
    renderer.domElement.setAttribute("aria-hidden", "true");
    drone.scale.setScalar(aircraftScale);
    for (const box of boxes) {
      const mesh = new three.Mesh(
        new three.BoxGeometry(box.w, box.h, box.d),
        new three.MeshStandardMaterial({ color: box.color, roughness: .58, metalness: .13 })
      );
      mesh.position.set(box.x, box.y, box.z);
      mesh.rotation.y = box.angle || 0;
      if (box.rotor) rotors.push({ mesh, restAngle: box.angle, direction: box.direction });
      drone.add(mesh);
    }
    scene.add(drone, new three.HemisphereLight(0xf6fbff, 0x7c8461, 1.75));
    const light = new three.DirectionalLight(0xffebc5, 2.4);
    light.position.set(-6, 7, 4);
    scene.add(light);
    renderer.domElement.addEventListener("webglcontextlost", () => {
      renderer.domElement.remove();
      threeView = undefined;
    });
    threeView = {
      resize() {
        camera.fov = 2 * Math.atan(height / (2 * focalLength)) * 180 / Math.PI;
        camera.near = .1;
        camera.far = 60;
        camera.setViewOffset(width, height, 0, height * (.5 - frameCenter), width, height);
        renderer.setSize(width, height);
      },
      draw({ pitch, roll }) {
        const x = worldX(cameraFocus.x, cameraFocus.z);
        const z = worldZ(cameraFocus.x, cameraFocus.z);
        camera.position.set(eye.x, eye.y, eye.z).setLength(cameraFocus.distance);
        camera.position.x += x;
        camera.position.y += cameraFocus.y;
        camera.position.z += z;
        camera.lookAt(x, cameraFocus.y, z);
        drone.position.set(state.x, state.height, state.z);
        drone.rotation.set(pitch, -state.yaw, roll, "YXZ");
        rotors.forEach(({ mesh, restAngle, direction }) => {
          mesh.rotation.y = restAngle + direction * state.rotorAngle;
        });
        renderer.render(scene, camera);
      }
    };
    threeView.resize();
    stage.insertBefore(renderer.domElement, canvas.nextSibling);
  } catch {
    // Canvas keeps the simulator available when the CDN or WebGL is unavailable.
    threeView = undefined;
  }
}

function resize() {
  width = Math.max(1, canvas.clientWidth);
  height = Math.max(1, canvas.clientHeight);
  focalLength = Math.min(width / 16, height / 10.8) * startingDistance;
  const resolution = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * resolution);
  canvas.height = Math.round(height * resolution);
  context.setTransform(resolution, 0, 0, resolution, 0, 0);
  landscape.width = width;
  landscape.height = height;
  paintedFocus = undefined;
  threeView?.resize();
}

const phaseText = {
  ready: ["離陸待機", "離陸する", "離陸ボタンを押して、ホバリング（空中で静止）から始めましょう。"],
  takeoff: ["離陸中", "離陸中", "機体が上昇し、空中で止まるまで待ちましょう。"],
  flying: ["飛行中", "着陸する", "カメラは機体を追いかけます。パッドへ戻るときは、画面左下の方向と距離を確認してください。"],
  landing: ["着陸中", "着陸中", "減速しながら、機体の下にある地面へ降ります。"],
  landed: ["着陸完了", "もう一度離陸", "着陸しました。↻ ボタンで初期位置に戻せます。"]
};

function setPhase(phase) {
  state.phase = phase;
  const [label, button, help] = phaseText[phase];
  status.lastElementChild.textContent = label;
  status.classList.toggle("airborne", ["takeoff", "flying", "landing"].includes(phase));
  stage.classList.toggle("flying", phase === "flying");
  action.innerHTML = `<span aria-hidden="true">${phase === "flying" || phase === "landing" ? "↓" : "↑"}</span> ${button}`;
  action.disabled = phase === "takeoff" || phase === "landing";
  hint.textContent = help;
}

function isPressed(key) {
  return keyboard.has(key) || controlPulse?.key === key || [...pointers.values()].includes(key);
}

function updateButtons() {
  for (const button of controlButtons) button.classList.toggle("pressed", isPressed(button.dataset.key));
}

function releaseControls() {
  keyboard.clear();
  pointers.clear();
  controlPulse = undefined;
  updateButtons();
}

window.addEventListener("keydown", event => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (state.phase !== "flying" || !controlKeys.has(key) || event.altKey || event.ctrlKey || event.metaKey || event.target.matches("input, textarea, select, [contenteditable]")) return;
  event.preventDefault();
  keyboard.add(key);
  updateButtons();
});
window.addEventListener("keyup", event => {
  keyboard.delete(event.key.length === 1 ? event.key.toLowerCase() : event.key);
  updateButtons();
});
window.addEventListener("blur", releaseControls);
for (const button of controlButtons) {
  button.addEventListener("pointerdown", event => {
    if (state.phase !== "flying" || event.button !== 0) return;
    button.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, button.dataset.key);
    updateButtons();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(type, event => {
      pointers.delete(event.pointerId);
      updateButtons();
    });
  }
  button.addEventListener("click", event => {
    if (event.detail === 0 && state.phase === "flying") {
      controlPulse = { key: button.dataset.key, remaining: .22 };
      updateButtons();
    }
  });
}

action.addEventListener("click", () => {
  releaseControls();
  setPhase(state.phase === "flying" ? "landing" : "takeoff");
});
document.querySelector("#reset").addEventListener("click", () => {
  Object.assign(state, restingFlight);
  Object.assign(cameraFocus, { x: 0, y: 0, z: 0, distance: startingDistance });
  releaseControls();
  setPhase("ready");
});

function moveHorizontal(dt, right, forward, turn) {
  state.yawRate = approach(state.yawRate, turn * 1.55, 4.5 * dt);
  state.yaw = (state.yaw + state.yawRate * dt + tau) % tau;
  const cos = Math.cos(state.yaw);
  const sin = Math.sin(state.yaw);
  const requestedSpeed = 5.5 / Math.max(1, Math.hypot(right, forward));
  const rightSpeed = state.vx * cos + state.vz * sin;
  const forwardSpeed = state.vx * sin - state.vz * cos;
  const rightError = right * requestedSpeed - rightSpeed;
  const forwardError = forward * requestedSpeed - forwardSpeed;
  const response = 4 / Math.max(1, Math.hypot(rightError, forwardError));

  // Tilting the thrust vector accelerates the aircraft, including when braking toward a hover.
  state.roll = damp(state.roll, -Math.atan(rightError * response / gravity), 12, dt);
  state.pitch = damp(state.pitch, -Math.atan(forwardError * response / gravity), 12, dt);
  const rightAcceleration = -gravity * Math.tan(state.roll);
  const forwardAcceleration = -gravity * Math.tan(state.pitch);
  state.vx += (rightAcceleration * cos + forwardAcceleration * sin) * dt;
  state.vz += (rightAcceleration * sin - forwardAcceleration * cos) * dt;

  const nextX = state.x + state.vx * dt;
  const nextZ = state.z + state.vz * dt;
  state.x = clamp(nextX, flightArea.minX, flightArea.maxX);
  state.z = clamp(nextZ, flightArea.minZ, flightArea.maxZ);
  if (state.x !== nextX) state.vx = 0;
  if (state.z !== nextZ) state.vz = 0;
}

function moveVertical(dt, targetSpeed, floor, ceiling) {
  state.vy = approach(state.vy, targetSpeed, 2.8 * dt);
  const nextHeight = state.height + state.vy * dt;
  state.height = clamp(nextHeight, floor, ceiling);
  if (state.height !== nextHeight) state.vy = 0;
}

function updateFlight(dt) {
  const flying = state.phase === "flying";
  const landing = state.phase === "landing";
  const takingOff = state.phase === "takeoff";
  const input = (positive, negative) => Number(isPressed(positive)) - Number(isPressed(negative));
  if (flying) {
    moveHorizontal(dt, input("ArrowRight", "ArrowLeft"), input("ArrowUp", "ArrowDown"), input("d", "a"));
    const ground = groundHeight(state.x, state.z);
    moveVertical(dt, input("w", "s") * 2.4, ground + .3, ground + maxAltitude);
  } else if (takingOff) {
    const ground = groundHeight(state.x, state.z);
    const target = ground + hoverHeight;
    moveVertical(dt, Math.min(1.3, Math.sqrt(3.6 * Math.max(0, target - state.height))), ground, target);
    if (state.height === target) {
      state.vy = 0;
      setPhase("flying");
    }
  } else if (landing) {
    moveHorizontal(dt, 0, 0, 0);
    const ground = groundHeight(state.x, state.z);
    const descentSpeed = Math.min(1.8, .14 + Math.max(0, state.height - ground) * 2.2);
    const braking = Math.hypot(state.vx, state.vz) > .65;
    moveVertical(dt, -descentSpeed, ground + (braking ? .3 : 0), ground + maxAltitude);
    if (state.height === ground) {
      Object.assign(state, { vx: 0, vy: 0, vz: 0, yawRate: 0, pitch: 0, roll: 0 });
      setPhase("landed");
    }
  }

  const rotorTarget = flying || takingOff || landing ? 82 + state.vy * 10 : 0;
  state.rotorSpeed = damp(state.rotorSpeed, rotorTarget, 5, dt);
  state.rotorAngle = (state.rotorAngle + state.rotorSpeed * dt) % tau;
  if (controlPulse) {
    controlPulse.remaining -= dt;
    if (controlPulse.remaining <= 0) {
      controlPulse = undefined;
      updateButtons();
    }
  }
}

const altitude = document.querySelector("#altitude");
const speed = document.querySelector("#speed");
const heading = document.querySelector("#heading");
const padDistance = document.querySelector("#pad-distance");
const padDirection = document.querySelector("#pad-direction");
function writeValue(element, value) {
  if (element.firstChild.nodeValue !== value) element.firstChild.nodeValue = value;
}

let lastTime = performance.now();
function followDrone(dt, ground, clearance) {
  const climb = Math.max(0, clearance - hoverHeight);
  cameraFocus.x = damp(cameraFocus.x, viewX(state.x, state.z), 5, dt);
  cameraFocus.z = damp(cameraFocus.z, viewZ(state.x, state.z), 5, dt);
  cameraFocus.y = damp(cameraFocus.y, ground + climb * .56, 4, dt);
  cameraFocus.distance = damp(cameraFocus.distance, startingDistance + climb * .85, 4, dt);
}

function frame(now) {
  const dt = clamp((now - lastTime) / 1000, 0, .05);
  lastTime = now;
  const steps = Math.max(1, Math.ceil(dt * 120));
  for (let step = 0; step < steps; step++) updateFlight(dt / steps);
  const ground = groundHeight(state.x, state.z);
  const clearance = Math.max(0, state.height - ground);
  followDrone(dt, ground, clearance);
  writeValue(altitude, clearance.toFixed(1) + " ");
  writeValue(speed, Math.hypot(state.vx, state.vy, state.vz).toFixed(1) + " ");
  writeValue(heading, String(Math.round(state.yaw / tau * 360) % 360).padStart(3, "0"));
  const range = Math.hypot(state.x, state.z);
  const bearing = range >= .5 ? Math.atan2(-viewX(state.x, state.z), viewZ(state.x, state.z)) : 0;
  writeValue(padDistance, Math.round(range) + " m");
  padDirection.style.rotate = bearing + "rad";
  drawGround(clearance);
  const attitude = aircraftAttitude(clearance);
  if (threeView) threeView.draw(attitude);
  else drawDrone(attitude);
  requestAnimationFrame(frame);
}

const checks = [...document.querySelectorAll(".checklist input")];
function updateChecklist() {
  document.querySelector("#progress").textContent = `確認済み ${checks.filter(check => check.checked).length} / ${checks.length}`;
}
for (const check of checks) check.addEventListener("change", updateChecklist);
window.addEventListener("pageshow", updateChecklist);

const links = [...document.querySelectorAll("nav a")];
function updateNavigation() {
  const current = links.find(link => link.hash === location.hash) || links[0];
  for (const link of links) {
    link.classList.toggle("active", link === current);
    if (link === current) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}
window.addEventListener("hashchange", updateNavigation);
updateNavigation();

new ResizeObserver(resize).observe(stage);
resize();
requestAnimationFrame(frame);
enableThree();
