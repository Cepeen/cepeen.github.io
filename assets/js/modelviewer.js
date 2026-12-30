import * as THREE from "./three/build/three.module.js";
import { GLTFLoader } from "./three/examples/jsm/loaders/GLTFLoader.js";
import { createEntryEffect, fullHeatTime } from "./atmospheric-entry.js";
import { createGame } from "./asteroid-game.js";

const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

if (!isMobile) {
    const container3D = document.getElementById("container3D");
    if (container3D) {
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 2000);

        let object = null;
        // Original trajectory at 60 fps, in world units per second.
        const velocity = new THREE.Vector3(-19.2, -2.4, -24);
        const start = new THREE.Vector3(200, 130, 300);
        let updateEntry, game;

        const loader = new GLTFLoader();
        loader.load(
            "assets/models/asteroid/scene.gltf",
            function (gltf) {
                object = gltf.scene;
                object.position.copy(start);
                scene.add(object);
                updateEntry = createEntryEffect(scene, object, camera, velocity);
                camera.updateMatrixWorld();
                game = createGame(renderer, camera, object);
                requestAnimationFrame(animate);
            },
            function (xhr) {
                console.log((xhr.loaded / xhr.total * 100) + '% loaded');
            },
            function (error) {
                console.error('Error loading model:', error);
                alert('Failed to load 3D model. Please try again later.');
            }
        );

        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        container3D.appendChild(renderer.domElement);

        camera.position.z = 400;

        const directionalLight = new THREE.DirectionalLight(0xffffff, 4);
        directionalLight.position.set(-1, 0, 0);
        scene.add(directionalLight);

        let previousTime;
        let elapsed = 0;
        function animate(now) {
            // Avoid skipping the flight after switching tabs.
            const dt = Math.min((now - (previousTime ?? now)) / 1000, 0.1);
            elapsed += dt;
            previousTime = now;
            // Ease only the translation after entry. At most 24 more seconds of
            // travel keeps the rock within 1540 units of the camera.
            const afterEntry = Math.max(0, elapsed - fullHeatTime);
            const travel = Math.min(elapsed, fullHeatTime) + afterEntry / (1 + afterEntry / 24);
            object.position.copy(start).addScaledVector(velocity, travel);
            if (game.update(dt)) {
                elapsed = 0;
                object.position.copy(start);
            }
            object.rotation.y = 0.048 * elapsed;
            object.rotation.z = -0.12 * elapsed;
            updateEntry(elapsed);
            renderer.render(scene, camera);
            game.render();
            requestAnimationFrame(animate);
        }

        function resize() {
            camera.aspect = window.innerWidth / window.innerHeight;
            // Keep at least the square viewport's horizontal field of view.
            camera.zoom = Math.min(1, camera.aspect);
            camera.updateProjectionMatrix();
            renderer.setSize(window.innerWidth, window.innerHeight);
        }
        resize();
        window.addEventListener('resize', resize);
    }
}
