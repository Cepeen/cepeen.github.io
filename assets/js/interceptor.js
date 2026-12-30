import * as THREE from "./three/build/three.module.js";

// Local +X is the nose. Mirrored panels share a single draw call.
export function createInterceptor(flare) {
    const ship = new THREE.Group();
    const hull = new THREE.Group();
    ship.add(hull);
    const vertices = [], colors = [];
    for (const side of [-1, 1]) {
        function panel(color, ...points) {
            for (let i = 2; i < points.length; i++) {
                for (const [x, y, z] of [points[0], points[i - 1], points[i]]) {
                    vertices.push(x, y * side, z);
                    colors.push(...new THREE.Color(color).toArray());
                }
            }
        }
        const nose = [29, 0, 0], spine = [-6, 0, 7], tip = [-21, 21, -2];
        const edge = [4, 8, 1], aft = [-17, 7, 1];
        panel(0x30353a, nose, edge, aft, [-18, 0, 0]);
        panel(side > 0 ? 0xb3b7b9 : 0x798187, nose, spine, edge);
        panel(0x595f65, spine, aft, edge);
        panel(0x24292e, spine, [-18, 0, 0], aft);
        panel(0x41474d, edge, tip, [-13, 11, 0], aft);
        panel(side > 0 ? 0x949b9e : 0x646c72, edge, tip, [-12, 14, 0]);
        panel(0x747572, [-7, 13, 1], [-10, 15, 1], [-15, 13, 1], [-13, 11, 1]);
        panel(0x192329, [15, 0, 4], [-3, 4, 6], [-8, 0, 8]);
        panel(side > 0 ? 0x81969e : 0x405865, [12, 0, 5], [-2, 2.8, 7], [-6, 0, 8.5]);
        panel(0x737c82, [0, 6, 4], [-18, 4, 4], [-18, 9, 3]);
        panel(0x272d32, [-6, 6, 5], [-19, 5, 5], [-19, 8, 5]);
        panel(0xb4c6cf, [-18, 4, 6], [-20, 4, 6], [-20, 9, 6], [-18, 9, 6]);
        panel(0xa6a59f, [-18, 19, 0], [-21, 21, 0], [-20, 18, 0]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    hull.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        vertexColors: true, side: THREE.DoubleSide
    })));

    const exhaust = new THREE.Group();
    hull.add(exhaust);
    for (const y of [-6.5, 6.5]) {
        const jet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flare(0x83a5b8));
        jet.material.opacity = 0.65;
        jet.position.set(-25, y, 0);
        exhaust.add(jet);
    }
    return {
        ship,
        bank(turn, thrust, time, dt) {
            hull.rotation.x = THREE.MathUtils.damp(hull.rotation.x, turn * 0.8, 7, dt);
            for (const jet of exhaust.children) {
                const length = 22 + 36 * thrust + 3 * Math.sin(time * 37 + jet.position.y);
                jet.scale.set(length, 13, 1);
                jet.position.x = -19 - length * 0.19;
            }
        }
    };
}
