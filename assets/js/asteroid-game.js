import * as THREE from "./three/build/three.module.js";
import { createInterceptor } from "./interceptor.js";
import { entryDelay } from "./atmospheric-entry.js";

const { clamp } = THREE.MathUtils;
const hitsToBreak = 6;

export function createGame(renderer, camera, asteroid) {
    // A second pass uses CSS pixels, with the origin at the lower left.
    const scene = new THREE.Scene();
    const view = new THREE.OrthographicCamera(0, 1, 1, 0, 1, 500);
    view.position.z = 250;
    const canvas = renderer.domElement;
    const rock = asteroid.getObjectByName("Icosphere");
    const radius = new THREE.Box3().setFromObject(rock).getSize(new THREE.Vector3()).x / 2;
    const target = new THREE.Vector3();
    const velocity = new THREE.Vector2();
    const keys = new Set();
    let active = false, idle = 0, time = 0, cooldown = 0, hits = 0, respawn = 0;
    let shotQueued = false;
    let entering = true;
    let width = 0, height = 0;

    const gradient = document.createElement("canvas");
    gradient.width = gradient.height = 64;
    const ctx = gradient.getContext("2d");
    const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, "white");
    glow.addColorStop(0.26, "rgba(255,255,255,.62)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 64, 64);
    const texture = new THREE.CanvasTexture(gradient);
    const flare = color => new THREE.MeshBasicMaterial({
        color, map: texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const { ship, bank } = createInterceptor(flare);
    ship.rotation.z = Math.PI;
    scene.add(ship);
    const pos = ship.position;

    function release() {
        active = false;
        shotQueued = false;
        keys.clear();
    }
    window.addEventListener("blur", release);
    document.addEventListener("focusin", release);
    document.addEventListener("visibilitychange", release);
    window.addEventListener("keyup", e => keys.delete(e.code));
    window.addEventListener("keydown", e => {
        if (entering) return;
        if (e.code === "Escape") return release();
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey ||
            e.target.isContentEditable || e.target.closest?.("input,textarea,select,button,a,[role=dialog]")) return;
        const arrow = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.code);
        if (!arrow && !(active && e.code === "Space")) return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.height || Math.abs(rect.top) > rect.height * 0.3 || (!active && e.repeat)) return;
        e.preventDefault();
        active = true;
        idle = 0;
        keys.add(e.code);
        if (e.code === "Space" && !e.repeat) shotQueued = true;
    });
    const observer = new IntersectionObserver(([entry]) => {
        if (entry.intersectionRatio < 0.7) release();
    }, { threshold: 0.7 });
    observer.observe(canvas);

    function fly(dt) {
        if (keys.size) idle = 0;
        else if (active && (idle += dt) > 15) release();
        let turn, thrust;
        if (active) {
            turn = Number(keys.has("ArrowLeft")) - Number(keys.has("ArrowRight"));
            thrust = Number(keys.has("ArrowUp"));
            ship.rotation.z += turn * dt * 2.85;
            velocity.x += Math.cos(ship.rotation.z) * thrust * 390 * dt;
            velocity.y += Math.sin(ship.rotation.z) * thrust * 390 * dt;
            velocity.multiplyScalar(Math.exp(-(keys.has("ArrowDown") ? 5 : 0.42) * dt));
            velocity.clampLength(0, 370);
        } else {
            const phase = time * 0.29;
            const x = width * (0.54 + 0.33 * Math.cos(phase));
            const y = height * (0.48 + 0.31 * Math.sin(phase * 2));
            velocity.set(x - pos.x, y - pos.y).multiplyScalar(1.7).clampLength(0, 190);
            const delta = velocity.angle() - ship.rotation.z;
            turn = clamp(Math.atan2(Math.sin(delta), Math.cos(delta)) * 2, -1, 1);
            ship.rotation.z += turn * dt * 1.8;
            thrust = velocity.length() / 460;
        }
        pos.x += velocity.x * dt;
        pos.y += velocity.y * dt;
        bank(turn, thrust, time, dt);
        // Let the autopilot cross the right edge before enabling wall collisions.
        if (entering && pos.x > width - 26) return;
        entering = false;
        if (pos.x < 26 || pos.x > width - 26) velocity.x *= -0.5;
        if (pos.y < 26 || pos.y > height - 26) velocity.y *= -0.5;
        pos.x = clamp(pos.x, 26, width - 26);
        pos.y = clamp(pos.y, 26, height - 26);
    }

    const beam = new THREE.Group();
    for (const [thickness, color] of [[7, 0x008aff], [2, 0xbfffff]]) {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(1, thickness),
            new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
        strip.position.x = 0.5;
        beam.add(strip);
    }
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(), flare(0xffad48));
    const debris = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1),
        new THREE.MeshStandardMaterial({ flatShading: true }), 96);
    debris.frustumCulled = false;
    const sun = new THREE.DirectionalLight(0xffedd7, 3);
    sun.position.set(-1, 1, 1);
    scene.add(beam, flash, debris, sun, new THREE.AmbientLight(0xaacaff, 0.8));
    const fragments = [];
    const fragment = new THREE.Object3D();
    const color = new THREE.Color();
    let flashLife = 0;
    function burst(x, y, size, broken) {
        flashLife = broken ? 0.5 : 0.17;
        flash.position.set(x, y, 15);
        flash.scale.setScalar(broken ? Math.max(140, size * 5) : 56);
        for (let i = 0; i < (broken ? 40 : 9); i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 45 + Math.random() * 175;
            const chunk = broken && i < 10;
            fragments.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
                age: 0, life: chunk ? 2.4 : 0.3 + Math.random() * 0.45,
                size: chunk ? size * (0.12 + Math.random() * 0.22) : 1 + Math.random() * 2 });
        }
    }

    function fire(r) {
        cooldown = 0.19;
        const angle = ship.rotation.z;
        const dx = Math.cos(angle), dy = Math.sin(angle);
        const x = target.x - pos.x, y = target.y - pos.y;
        const along = dx * x + dy * y;
        const offset = Math.abs(dx * y - dy * x);
        let length = Math.hypot(width, height);
        beam.rotation.z = angle;
        // A small angular tolerance keeps the distant, tiny rock hittable.
        if (asteroid.visible && along > 0 && offset < r + Math.min(20, along * 0.045)) {
            beam.rotation.z = Math.atan2(y, x);
            length = Math.max(0, Math.hypot(x, y) - r * 0.88);
            if (++hits === hitsToBreak) {
                burst(target.x, target.y, r, true);
                asteroid.visible = false;
                respawn = 3;
            } else {
                burst(pos.x + length * Math.cos(beam.rotation.z),
                    pos.y + length * Math.sin(beam.rotation.z), r, false);
            }
        }
        beam.position.set(pos.x + 25 * Math.cos(beam.rotation.z), pos.y + 25 * Math.sin(beam.rotation.z), -12);
        beam.scale.x = Math.max(0, length - 25);
    }

    function update(dt) {
        time += dt;
        // Only delay the first arrival. Respawning the rock keeps the pilot in control.
        if (time <= entryDelay) return false;
        if (width !== canvas.width || height !== canvas.height) {
            pos.x = width ? pos.x * canvas.width / width : canvas.width + 32;
            pos.y = height ? pos.y * canvas.height / height : canvas.height * 0.32;
            view.right = width = canvas.width;
            view.top = height = canvas.height;
            view.updateProjectionMatrix();
        }
        fly(dt);
        target.copy(asteroid.position).project(camera);
        target.x = (target.x + 1) * width / 2;
        target.y = (target.y + 1) * height / 2;
        const r = radius * camera.projectionMatrix.elements[5] * height /
            (2 * (camera.position.z - asteroid.position.z));
        cooldown -= dt;
        if ((shotQueued || keys.has("Space")) && cooldown <= 0) {
            fire(r);
            shotQueued = false;
        }
        beam.visible = cooldown > 0.07;
        for (const strip of beam.children) {
            strip.material.opacity = clamp((cooldown - 0.07) / 0.12, 0, 1) *
                (strip === beam.children[0] ? 0.42 : 1);
        }
        flashLife = Math.max(0, flashLife - dt);
        flash.visible = flashLife > 0;
        flash.material.opacity = Math.min(1, flashLife * 7);
        rock.material.emissive.setRGB(1, 0.12, 0.01);
        rock.material.emissiveIntensity = hits * 0.045 + flashLife * 3;
        for (let i = fragments.length - 1; i >= 0; i--) {
            const f = fragments[i];
            f.age += dt;
            if (f.age >= f.life) {
                fragments.splice(i, 1);
                continue;
            }
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            fragment.position.set(f.x, f.y, -25);
            fragment.rotation.set(i + time * 4, time * 3, time * 5);
            fragment.scale.setScalar(f.size * Math.sqrt(1 - f.age / f.life));
            fragment.updateMatrix();
            debris.setMatrixAt(i, fragment.matrix);
            debris.setColorAt(i, color.setHex(f.age < 0.22 ? 0xffb33e : f.life > 1 ? 0x665654 : 0xff5115));
        }
        debris.count = fragments.length;
        if (debris.count) {
            debris.instanceMatrix.needsUpdate = debris.instanceColor.needsUpdate = true;
        }
        if (!asteroid.visible && (respawn -= dt) <= 0) {
            asteroid.visible = true;
            hits = 0;
            rock.material.emissiveIntensity = 0;
            return true;
        }
        return false;
    }
    function render() {
        if (time <= entryDelay) return;
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(scene, view);
        renderer.autoClear = true;
    }
    return { update, render };
}
