import * as THREE from "./three/build/three.module.js";

export const entryDelay = 10;
const heatingSeconds = 26;
export const fullHeatTime = entryDelay + heatingSeconds;

export function createEntryEffect(scene, asteroid, camera, velocity) {
    const rock = asteroid.getObjectByName("Icosphere");
    const uniforms = {
        heat: { value: 0 },
        time: { value: 0 },
        direction: { value: velocity.clone().normalize() }
    };

    // Reuse the surface so the incandescent rim follows the rotating silhouette.
    const shell = new THREE.Mesh(rock.geometry, new THREE.ShaderMaterial({
        uniforms, transparent: true, depthWrite: false,
        vertexShader: `
            uniform float heat;
            varying vec3 vNormal, vEye;
            void main() {
                vec4 p = modelViewMatrix * vec4(position * (1.002 + heat * 0.025), 1.0);
                vNormal = normalMatrix * normal;
                vEye = -p.xyz;
                gl_Position = projectionMatrix * p;
            }`,
        fragmentShader: `
            uniform vec3 direction;
            uniform float heat;
            varying vec3 vNormal, vEye;
            void main() {
                vec3 n = normalize(vNormal);
                float rim = pow(1.0 - max(0.0, dot(n, normalize(vEye))), 2.0);
                float front = smoothstep(-0.65, 0.55, dot(n, mat3(viewMatrix) * direction));
                float glow = (0.25 + 0.75 * front) * (rim * 1.7 + front * 0.4);
                vec3 color = mix(vec3(1., .22, .04), vec3(1., .94, .72), heat * min(glow, 1.));
                gl_FragColor = vec4(color, heat * min(glow, 1.));
            }`
    }));
    rock.add(shell);

    // The wake lies in the camera plane, occluded by the solid rock.
    const wake = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
        uniforms, transparent: true, depthWrite: false,
        vertexShader: `
            varying vec2 p;
            void main() {
                p = uv * vec2(8., 4.) - vec2(2., 2.);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }`,
        fragmentShader: `
            uniform float time, heat;
            varying vec2 p;
            float hash(vec2 q) {
                return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453);
            }
            float noise(vec2 q) {
                vec2 i = floor(q), f = fract(q);
                f = f * f * (3. - 2. * f);
                return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
                           mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
            }
            void main() {
                vec2 q = vec2(p.x * 2. - time * 6., p.y * 8.);
                float flow = .65 * noise(q) + .35 * noise(q * 2.7);
                float x = max(p.x, 0.);
                float fade = 1. - smoothstep(0., 1. + 5. * heat, x);
                float r = length(vec2(min(p.x, 0.), p.y)) + (.5 - flow) * (.13 + .18 * x);
                float edge = abs(r - (.99 - .09 * x));
                float shock = exp(-edge * 9.) * fade;
                float plume = exp(-edge * 2.8) * (0.35 + flow) * fade;
                float halo = exp(-3. * abs(length(p) - 1.));
                float mask = 1. - smoothstep(1.5, 2., max(abs(p.y), -p.x));
                float intensity = heat * mask * (.52 * halo + plume + .65 * shock);
                vec3 col = mix(vec3(1., .18, .025), vec3(1., .88, .58), min(1., intensity * .72));
                gl_FragColor = vec4(col, min(.96, intensity));
            }`
    }));
    wake.renderOrder = 1;
    shell.renderOrder = 2;
    const size = new THREE.Box3().setFromObject(rock).getSize(new THREE.Vector3());
    const radius = (size.x + size.y + size.z) / 6;
    wake.scale.set(8 * radius, 4 * radius, 1);
    scene.add(wake);

    // Start opposite the projected flight path, then level out by full heat.
    const start = asteroid.position;
    const depth = camera.position.z - start.z;
    const initialAngle = Math.atan2(
        -velocity.y * depth - velocity.z * start.y,
        -velocity.x * depth - velocity.z * start.x
    );
    const tail = new THREE.Vector3();
    return elapsed => {
        const seconds = elapsed - entryDelay;
        shell.visible = wake.visible = asteroid.visible && seconds > 0;
        if (!wake.visible) return;
        uniforms.time.value = seconds;
        uniforms.heat.value = THREE.MathUtils.smoothstep(seconds, 0, heatingSeconds);
        const angle = initialAngle * (1 - uniforms.heat.value);
        wake.rotation.z = angle;
        tail.set(Math.cos(angle), Math.sin(angle), 0);
        wake.position.copy(asteroid.position).addScaledVector(tail, 2 * radius);
    };
}
