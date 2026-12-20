"use client";

import { ArrowCounterClockwise, Lightning, Pause, Play, ShieldCheck } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

export type AnatomyPartId = "feeds" | "quorum" | "breaker" | "pool";

export interface CircuitQuorumStageProps {
  readonly trippedCount: number;
  readonly assetCount: number;
  readonly latestLedger: number;
  readonly degraded: boolean;
  readonly activeScenario?: string | null;
}

const ANATOMY_PARTS: ReadonlyArray<{
  readonly id: AnatomyPartId;
  readonly label: string;
  readonly detail: string;
  readonly targetRotX: number;
  readonly targetRotY: number;
}> = [
  {
    id: "feeds",
    label: "1. Feeds",
    detail: "Parallel SEP-40 price feeds (Reflector + secondary/sandbox) stream into the breaker.",
    targetRotX: 0.14,
    targetRotY: 0.42,
  },
  {
    id: "quorum",
    label: "2. Quorum",
    detail: "Computes trimmed median/midpoint, enforces spread <= 300 bps and fresh timestamps.",
    targetRotX: 0.24,
    targetRotY: 0.04,
  },
  {
    id: "breaker",
    label: "3. Breaker",
    detail: "Snaps open atomically on breach and extends Soroban TTL to 518,400 ledgers.",
    targetRotX: 0.08,
    targetRotY: -0.18,
  },
  {
    id: "pool",
    label: "4. Pool",
    detail: "Blend lending pool calls lastprice() -> None (or safe TWAP), halting bad borrows.",
    targetRotX: 0.14,
    targetRotY: -0.46,
  },
];

const DEFAULT_ROT_X = 0.12;
const DEFAULT_ROT_Y = -0.16;

function supportsWebGL(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext && (canvas.getContext("webgl2") || canvas.getContext("webgl")),
    );
  } catch {
    return false;
  }
}

/**
 * Resolves a CSS custom property value (including OKLCH) into a THREE.Color
 * via an off-DOM 1x1 2D canvas without inserting probe nodes into the DOM
 * or triggering forced synchronous reflow.
 */
function createCssColorResolver(sourceEl: HTMLElement) {
  const styles = getComputedStyle(sourceEl);
  const probeCanvas = document.createElement("canvas");
  probeCanvas.width = 1;
  probeCanvas.height = 1;
  const ctx = probeCanvas.getContext("2d", { willReadFrequently: true });

  return (token: string, fallbackRgb: readonly [number, number, number]): THREE.Color => {
    const value = styles.getPropertyValue(token).trim();
    if (!ctx || value.length === 0) {
      return new THREE.Color(fallbackRgb[0], fallbackRgb[1], fallbackRgb[2]);
    }
    try {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      const pixel = ctx.getImageData(0, 0, 1, 1).data;
      const r = (pixel[0] ?? 0) / 255;
      const g = (pixel[1] ?? 0) / 255;
      const b = (pixel[2] ?? 0) / 255;
      return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
    } catch {
      return new THREE.Color(fallbackRgb[0], fallbackRgb[1], fallbackRgb[2]);
    }
  };
}

export function CircuitQuorumStage({
  trippedCount,
  assetCount,
  latestLedger,
  degraded,
  activeScenario,
}: CircuitQuorumStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglAvailable] = useState<boolean>(() => supportsWebGL());
  const [motionPaused, setMotionPaused] = useState<boolean>(false);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [selectedPart, setSelectedPart] = useState<AnatomyPartId>("breaker");
  const [previewTripped, setPreviewTripped] = useState<boolean | null>(null);
  const [isOrbited, setIsOrbited] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const realTripped = trippedCount > 0;
  const effectiveTripped = previewTripped ?? realTripped;

  // Reset local visual override whenever real on-chain circuit state changes
  const prevRealTrippedRef = useRef<boolean>(realTripped);
  useEffect(() => {
    if (prevRealTrippedRef.current !== realTripped) {
      prevRealTrippedRef.current = realTripped;
      setPreviewTripped(null);
    }
  }, [realTripped]);

  const liveStateRef = useRef({
    effectiveTripped,
    motionPaused,
    selectedPart,
  });
  const targetRotRef = useRef({ x: DEFAULT_ROT_X, y: DEFAULT_ROT_Y });
  const invalidateRef = useRef<(() => void) | null>(null);
  const contextLostRef = useRef<boolean>(false);

  useEffect(() => {
    liveStateRef.current = { effectiveTripped, motionPaused, selectedPart };
    invalidateRef.current?.();
  }, [effectiveTripped, motionPaused, selectedPart]);

  useEffect(() => {
    if (!webglAvailable) {
      return;
    }
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const resolveTokenColor = createCssColorResolver(container);
    const cobaltColor = resolveTokenColor("--color-accent", [0.21, 0.35, 0.96]);
    const amberColor = resolveTokenColor("--color-accent-2", [0.92, 0.7, 0.03]);
    const errorColor = resolveTokenColor("--color-error", [0.85, 0.25, 0.15]);
    const successColor = resolveTokenColor("--color-success", [0.13, 0.59, 0.36]);
    const paperColor = resolveTokenColor("--color-paper", [0.93, 0.94, 0.97]);
    const ruleColor = resolveTokenColor("--color-ink-rule", [0.25, 0.27, 0.34]);
    const ink2Color = resolveTokenColor("--color-ink-2", [0.16, 0.18, 0.22]);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      contextLostRef.current = true;
      setContextLost(true);
      return;
    }

    const isMobile = window.matchMedia("(max-width: 767px)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
    camera.position.set(0.15, 2.45, 5.25);
    camera.lookAt(0.05, -0.05, 0);

    const keyLight = new THREE.DirectionalLight(paperColor, 2.25);
    keyLight.position.set(4.0, 6.2, 5.0);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(cobaltColor, 1.5);
    rimLight.position.set(-4.5, 2.8, -3.5);
    scene.add(rimLight);

    const ambientLight = new THREE.AmbientLight(paperColor, 0.78);
    scene.add(ambientLight);

    const rig = new THREE.Group();
    scene.add(rig);

    // 1. Machined switchgear chassis baseplate
    const baseGeo = new THREE.BoxGeometry(4.48, 0.18, 2.25);
    const baseMat = new THREE.MeshStandardMaterial({
      color: ink2Color,
      metalness: 0.42,
      roughness: 0.52,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.set(0, -0.42, 0);
    rig.add(baseMesh);

    const baseEdgesGeo = new THREE.EdgesGeometry(baseGeo, 15);
    const baseEdgeMat = new THREE.LineBasicMaterial({
      color: ruleColor,
      transparent: true,
      opacity: 0.9,
    });
    baseMesh.add(new THREE.LineSegments(baseEdgesGeo, baseEdgeMat));

    // 2. Front ledger calibration ticks (18 instances, 1 draw call)
    const tickCount = 18;
    const tickGeo = new THREE.BoxGeometry(0.045, 0.065, 0.16);
    const tickMat = new THREE.MeshStandardMaterial({
      color: amberColor,
      metalness: 0.25,
      roughness: 0.35,
    });
    const tickInstanced = new THREE.InstancedMesh(tickGeo, tickMat, tickCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tickCount; i += 1) {
      const t = i / (tickCount - 1);
      dummy.position.set(-1.92 + t * 3.84, -0.3, 0.96);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, i % 3 === 0 ? 1.85 : 1, 1);
      dummy.updateMatrix();
      tickInstanced.setMatrixAt(i, dummy.matrix);
    }
    tickInstanced.instanceMatrix.needsUpdate = true;
    rig.add(tickInstanced);

    // 3. Three parallel SEP-40 source busbars (Reflector Crypto, Reflector FX, Reference/Sandbox)
    const busZPositions = [-0.58, 0, 0.58] as const;
    const sourceColors = [successColor, cobaltColor, amberColor] as const;
    const sourceGeo = new THREE.BoxGeometry(1.48, 0.11, 0.22);
    const termCapGeo = new THREE.BoxGeometry(0.28, 0.3, 0.32);
    const feedsEdgeMat = new THREE.LineBasicMaterial({
      color: paperColor,
      transparent: true,
      opacity: 0.32,
    });

    const sourceMats: THREE.MeshStandardMaterial[] = [];
    const capEdgeGeo = new THREE.EdgesGeometry(termCapGeo, 15);
    busZPositions.forEach((zPos, idx) => {
      const srcColor = sourceColors[idx] ?? cobaltColor;
      const barMat = new THREE.MeshStandardMaterial({
        color: srcColor,
        metalness: 0.35,
        roughness: 0.3,
        emissive: srcColor,
        emissiveIntensity: 0.12,
      });
      sourceMats.push(barMat);

      const barMesh = new THREE.Mesh(sourceGeo, barMat);
      barMesh.position.set(-1.14, -0.24, zPos);
      rig.add(barMesh);

      const capMesh = new THREE.Mesh(termCapGeo, barMat);
      capMesh.position.set(-1.86, -0.14, zPos);
      capMesh.add(new THREE.LineSegments(capEdgeGeo, feedsEdgeMat));
      rig.add(capMesh);
    });

    // 4. Central Quorum Collector Block
    const collectorGeo = new THREE.BoxGeometry(0.48, 0.44, 1.58);
    const collectorMat = new THREE.MeshStandardMaterial({
      color: cobaltColor,
      metalness: 0.48,
      roughness: 0.26,
      emissive: cobaltColor,
      emissiveIntensity: 0.18,
    });
    const collectorMesh = new THREE.Mesh(collectorGeo, collectorMat);
    collectorMesh.position.set(-0.24, -0.08, 0);
    rig.add(collectorMesh);

    const collectorEdgeGeo = new THREE.EdgesGeometry(collectorGeo, 15);
    const collectorEdgeMat = new THREE.LineBasicMaterial({
      color: paperColor,
      transparent: true,
      opacity: 0.65,
    });
    collectorMesh.add(new THREE.LineSegments(collectorEdgeGeo, collectorEdgeMat));

    // Status beacon strip atop the collector
    const statusBarGeo = new THREE.BoxGeometry(0.14, 0.06, 1.4);
    const statusBarMat = new THREE.MeshBasicMaterial({ color: successColor });
    const statusBar = new THREE.Mesh(statusBarGeo, statusBarMat);
    statusBar.position.set(-0.24, 0.17, 0);
    rig.add(statusBar);

    // 5. Right-side Blend Lending Pool Output Block
    const loadBlockGeo = new THREE.BoxGeometry(0.48, 0.44, 1.58);
    const loadBlockMat = new THREE.MeshStandardMaterial({
      color: ink2Color,
      metalness: 0.46,
      roughness: 0.34,
      emissive: successColor,
      emissiveIntensity: 0.08,
    });
    const loadBlock = new THREE.Mesh(loadBlockGeo, loadBlockMat);
    loadBlock.position.set(1.56, -0.08, 0);
    rig.add(loadBlock);

    const loadEdgeMat = new THREE.LineBasicMaterial({
      color: paperColor,
      transparent: true,
      opacity: 0.42,
    });
    loadBlock.add(new THREE.LineSegments(collectorEdgeGeo, loadEdgeMat));

    const outputRailGeo = new THREE.BoxGeometry(0.44, 0.14, 0.98);
    const outputRailMat = new THREE.MeshStandardMaterial({
      color: successColor,
      metalness: 0.32,
      roughness: 0.36,
      emissive: successColor,
      emissiveIntensity: 0.15,
    });
    const outputRail = new THREE.Mesh(outputRailGeo, outputRailMat);
    outputRail.position.set(1.96, -0.22, 0);
    rig.add(outputRail);

    // 6. Dual-blade articulating mechanical knife-switch assembly
    const pivotGroup = new THREE.Group();
    pivotGroup.position.set(1.56, 0.12, 0);
    rig.add(pivotGroup);

    const bladeGeo = new THREE.BoxGeometry(1.78, 0.11, 0.16);
    const bladeMat = new THREE.MeshStandardMaterial({
      color: paperColor,
      metalness: 0.65,
      roughness: 0.22,
      emissive: paperColor,
      emissiveIntensity: 0.04,
    });
    const bladeEdgeGeo = new THREE.EdgesGeometry(bladeGeo, 15);
    const breakerEdgeMat = new THREE.LineBasicMaterial({
      color: amberColor,
      transparent: true,
      opacity: 0.55,
    });

    const bladeFront = new THREE.Mesh(bladeGeo, bladeMat);
    bladeFront.position.set(-0.88, 0.06, 0.42);
    bladeFront.add(new THREE.LineSegments(bladeEdgeGeo, breakerEdgeMat));
    pivotGroup.add(bladeFront);

    const bladeBack = new THREE.Mesh(bladeGeo, bladeMat);
    bladeBack.position.set(-0.88, 0.06, -0.42);
    bladeBack.add(new THREE.LineSegments(bladeEdgeGeo, breakerEdgeMat));
    pivotGroup.add(bladeBack);

    const crossbarGeo = new THREE.BoxGeometry(0.16, 0.15, 1.2);
    const crossbarMat = new THREE.MeshStandardMaterial({
      color: amberColor,
      metalness: 0.28,
      roughness: 0.32,
      emissive: amberColor,
      emissiveIntensity: 0.15,
    });
    const crossbar = new THREE.Mesh(crossbarGeo, crossbarMat);
    crossbar.position.set(-1.66, 0.09, 0);
    pivotGroup.add(crossbar);

    const hingeGeo = new THREE.BoxGeometry(0.24, 0.24, 1.24);
    const hingeMesh = new THREE.Mesh(hingeGeo, baseMat);
    hingeMesh.position.set(0, 0.04, 0);
    pivotGroup.add(hingeMesh);

    // 7. Live animated signal packets (12 instances: 6 inbound on feeds, 6 outbound to pool)
    const packetCount = 12;
    const packetGeo = new THREE.BoxGeometry(0.18, 0.075, 0.12);
    const packetMat = new THREE.MeshBasicMaterial({ color: paperColor });
    const packetInstanced = new THREE.InstancedMesh(packetGeo, packetMat, packetCount);
    const packetPhases = new Float32Array(packetCount);
    const packetColorTemp = new THREE.Color();

    for (let i = 0; i < packetCount; i += 1) {
      packetPhases[i] = (i % 6) / 6;
      const laneIdx = i % 3;
      const laneColor = i < 6 ? (sourceColors[laneIdx] ?? amberColor) : successColor;
      packetColorTemp.copy(laneColor).lerp(paperColor, 0.55);
      packetInstanced.setColorAt(i, packetColorTemp);
    }
    if (packetInstanced.instanceColor) {
      packetInstanced.instanceColor.needsUpdate = true;
    }
    rig.add(packetInstanced);

    const updatePackets = (dt: number, tripped: boolean, animateFlow: boolean) => {
      for (let i = 0; i < packetCount; i += 1) {
        const isInbound = i < 6;
        const speed = isInbound ? 0.58 : 0.64;
        let phase = packetPhases[i] ?? 0;

        if (animateFlow) {
          phase = (phase + dt * speed) % 1;
          packetPhases[i] = phase;
        }

        const laneIdx = i % 3;
        const laneZ = busZPositions[laneIdx] ?? 0;

        if (isInbound) {
          // Inbound packets always stream live from SEP-40 feed caps into Quorum Collector
          const x = -1.78 + phase * 1.44;
          dummy.position.set(x, -0.1, laneZ);
          dummy.scale.set(1, 1, 1);
          packetColorTemp
            .copy(tripped && laneIdx === 2 ? errorColor : (sourceColors[laneIdx] ?? amberColor))
            .lerp(paperColor, 0.52);
        } else if (tripped) {
          // When breaker snaps OPEN, outbound flow is blocked dead at the collector boundary
          const x = -0.02 + Math.min(phase, 0.12) * 0.65;
          dummy.position.set(x, 0.04, (i - 8.5) * 0.22);
          const flashScale = 0.001;
          dummy.scale.set(flashScale, flashScale, flashScale);
          packetColorTemp.copy(errorColor);
        } else {
          // When ARMED, verified quorum packets cross the closed knife-switch into Blend Pool
          const x = -0.02 + phase * 1.98;
          dummy.position.set(x, 0.21, laneIdx === 1 ? 0 : laneIdx === 0 ? -0.42 : 0.42);
          dummy.scale.set(1.08, 1, 1);
          packetColorTemp.copy(successColor).lerp(paperColor, 0.6);
        }

        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        packetInstanced.setMatrixAt(i, dummy.matrix);
        packetInstanced.setColorAt(i, packetColorTemp);
      }
      packetInstanced.instanceMatrix.needsUpdate = true;
      if (packetInstanced.instanceColor) {
        packetInstanced.instanceColor.needsUpdate = true;
      }
    };

    let disposed = false;
    let inViewport = true;
    let pageVisible = !document.hidden;
    let frameId = 0;
    let lastTime = performance.now();
    let pulsePhase = 0;
    let settledOnce = false;
    let dragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let rotStartX = DEFAULT_ROT_X;
    let rotStartY = DEFAULT_ROT_Y;

    const pulseTargetColor = new THREE.Color();
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;

    const canRender = () => !disposed && inViewport && pageVisible && !contextLostRef.current;

    const renderFrame = (now: number) => {
      frameId = 0;
      if (!canRender()) {
        return;
      }
      const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 1 / 24);
      lastTime = now;

      const state = liveStateRef.current;
      const isTripped = state.effectiveTripped;
      const activeMotion = !reducedMotion && !state.motionPaused;
      const instant = reducedMotion || !settledOnce;
      const damping = instant ? 1 : 1 - 0.0012 ** dt;
      settledOnce = true;

      const targetArmRotZ = isTripped ? -0.82 : 0.0;
      const targetCollectorColor = isTripped ? errorColor : cobaltColor;
      const targetOutputColor = isTripped ? errorColor : successColor;

      // Anatomy highlight intensities
      const feedsActive = state.selectedPart === "feeds";
      const quorumActive = state.selectedPart === "quorum";
      const breakerActive = state.selectedPart === "breaker";
      const poolActive = state.selectedPart === "pool";

      feedsEdgeMat.opacity = feedsActive ? 0.95 : 0.28;
      collectorEdgeMat.opacity = quorumActive ? 1.0 : 0.52;
      breakerEdgeMat.opacity = breakerActive ? 1.0 : 0.42;
      loadEdgeMat.opacity = poolActive ? 1.0 : 0.36;

      for (const mat of sourceMats) {
        mat.emissiveIntensity = feedsActive ? 0.55 : 0.12;
      }
      collectorMat.emissiveIntensity = quorumActive ? 0.48 : 0.16;
      bladeMat.emissiveIntensity = breakerActive ? 0.28 : 0.04;
      loadBlockMat.emissive.copy(targetOutputColor);
      loadBlockMat.emissiveIntensity = poolActive ? 0.42 : 0.08;

      if (activeMotion) {
        pulsePhase += dt * (isTripped ? 4.4 : 2.1);
        const pulseMix = 0.5 + 0.5 * Math.sin(pulsePhase);
        if (isTripped) {
          pulseTargetColor.copy(errorColor).lerp(amberColor, pulseMix * 0.5);
          statusBarMat.color.copy(pulseTargetColor);
        } else {
          pulseTargetColor.copy(successColor).lerp(paperColor, pulseMix * 0.25);
          statusBarMat.color.copy(pulseTargetColor);
        }
      } else {
        statusBarMat.color.lerp(targetOutputColor, damping);
      }

      collectorMat.color.lerp(targetCollectorColor, damping);
      collectorMat.emissive.copy(collectorMat.color);
      outputRailMat.color.lerp(targetOutputColor, damping);
      outputRailMat.emissive.copy(outputRailMat.color);

      // Update live signal packets (frozen instantly when paused!)
      updatePackets(dt, isTripped, activeMotion);

      const targetX = targetRotRef.current.x;
      const targetY = targetRotRef.current.y;
      rig.rotation.x += (targetX - rig.rotation.x) * damping;
      rig.rotation.y += (targetY - rig.rotation.y) * damping;
      pivotGroup.rotation.z += (targetArmRotZ - pivotGroup.rotation.z) * damping;

      renderer.render(scene, camera);

      const armSettled = Math.abs(targetArmRotZ - pivotGroup.rotation.z) < 0.002;
      const rigSettled =
        Math.abs(targetX - rig.rotation.x) < 0.002 && Math.abs(targetY - rig.rotation.y) < 0.002;

      if (activeMotion || !armSettled || !rigSettled || dragging) {
        frameId = requestAnimationFrame(renderFrame);
      }
    };

    const invalidate = () => {
      if (!canRender() || frameId !== 0) {
        return;
      }
      lastTime = performance.now();
      frameId = requestAnimationFrame(renderFrame);
    };
    invalidateRef.current = invalidate;

    const resize = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width <= 0 || height <= 0) {
        return;
      }
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      const mobile = window.matchMedia("(max-width: 767px)").matches;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
      renderer.setSize(width, height, false);
      if (canRender()) {
        updatePackets(0, liveStateRef.current.effectiveTripped, false);
        renderer.render(scene, camera);
      }
      invalidate();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) {
        return;
      }
      dragging = true;
      setIsDragging(true);
      dragStartX = event.clientX;
      dragStartY = event.clientY;
      rotStartX = targetRotRef.current.x;
      rotStartY = targetRotRef.current.y;
      if (typeof container.setPointerCapture === "function" && event.isTrusted) {
        container.setPointerCapture(event.pointerId);
      }
      invalidate();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) {
        return;
      }
      const dx = event.clientX - dragStartX;
      const dy = event.clientY - dragStartY;
      targetRotRef.current.y = Math.max(-0.95, Math.min(0.95, rotStartY + dx * 0.008));
      targetRotRef.current.x = Math.max(-0.22, Math.min(0.68, rotStartX + dy * 0.006));
      setIsOrbited(true);
      invalidate();
    };

    const endDrag = (event: PointerEvent) => {
      if (!dragging) {
        return;
      }
      dragging = false;
      setIsDragging(false);
      if (
        typeof container.hasPointerCapture === "function" &&
        container.hasPointerCapture(event.pointerId)
      ) {
        container.releasePointerCapture(event.pointerId);
      }
      invalidate();
    };

    const onVisibilityChange = () => {
      pageVisible = !document.hidden;
      if (pageVisible) {
        invalidate();
      } else if (frameId !== 0) {
        cancelAnimationFrame(frameId);
        frameId = 0;
      }
    };

    const onMotionChange = () => {
      reducedMotion = motionQuery.matches;
      invalidate();
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      contextLostRef.current = true;
      setContextLost(true);
      if (frameId !== 0) {
        cancelAnimationFrame(frameId);
        frameId = 0;
      }
    };

    const onContextRestored = () => {
      contextLostRef.current = false;
      setContextLost(false);
      resize();
      invalidate();
    };

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) {
          return;
        }
        inViewport = entry.isIntersecting;
        if (inViewport) {
          invalidate();
        } else if (frameId !== 0) {
          cancelAnimationFrame(frameId);
          frameId = 0;
        }
      },
      { threshold: 0.01 },
    );
    intersectionObserver.observe(container);

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", endDrag);
    container.addEventListener("pointercancel", endDrag);
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);
    document.addEventListener("visibilitychange", onVisibilityChange);
    motionQuery.addEventListener("change", onMotionChange);

    resize();
    invalidate();

    return () => {
      disposed = true;
      invalidateRef.current = null;
      if (frameId !== 0) {
        cancelAnimationFrame(frameId);
        frameId = 0;
      }
      intersectionObserver.disconnect();
      resizeObserver.disconnect();
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", endDrag);
      container.removeEventListener("pointercancel", endDrag);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery.removeEventListener("change", onMotionChange);

      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) {
          geometries.add(mesh.geometry);
        }
        if (mesh.material) {
          const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const item of list) {
            materials.add(item);
          }
        }
      });
      for (const geo of geometries) {
        geo.dispose();
      }
      for (const mat of materials) {
        mat.dispose();
      }
      scene.clear();
      renderer.dispose();
      if (!contextLostRef.current) {
        renderer.forceContextLoss();
      }
      renderer.domElement.remove();
    };
  }, [webglAvailable]);

  function handleSelectPart(partId: AnatomyPartId) {
    setSelectedPart(partId);
    const meta = ANATOMY_PARTS.find((item) => item.id === partId);
    if (meta) {
      targetRotRef.current.x = meta.targetRotX;
      targetRotRef.current.y = meta.targetRotY;
      setIsOrbited(partId !== "breaker");
      invalidateRef.current?.();
    }
  }

  function handleResetView() {
    targetRotRef.current.x = DEFAULT_ROT_X;
    targetRotRef.current.y = DEFAULT_ROT_Y;
    setIsOrbited(false);
    invalidateRef.current?.();
  }

  const activePartMeta = ANATOMY_PARTS.find((item) => item.id === selectedPart) ?? ANATOMY_PARTS[2];
  const isPreviewMode = previewTripped !== null;

  return (
    <div className="border border-ink-rule bg-ink flex flex-col">
      <div className="relative h-[220px] sm:h-[236px] w-full overflow-hidden">
        {webglAvailable && !contextLost ? (
          <div
            ref={containerRef}
            role="img"
            style={{ touchAction: "none" }}
            className={`h-full w-full select-none ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
            aria-label="Interactive 3D SEP-40 quorum busbar and knife-switch circuit breaker anatomy. Drag to orbit."
          />
        ) : (
          <div className="h-full w-full flex flex-col justify-between p-4 text-paper">
            <div className="text-xs text-ink-muted">SEP-40 Switchgear Telemetry Rig</div>
            <div className="space-y-1">
              <div className="figure text-2xl font-extrabold">
                {effectiveTripped ? "BREAKER OPEN" : "ALL ARMED"}
              </div>
              <div className="text-xs text-paper-2">
                Quorum channels: {String(assetCount)} assets | Ledger{" "}
                {latestLedger > 0 ? latestLedger.toLocaleString("en-US") : "offline"}
              </div>
            </div>
            <div className="text-xs text-ink-muted">
              {degraded
                ? "Upstream partial degradation flagged"
                : "Cross-source feed quorum synced"}
            </div>
          </div>
        )}

        {/* Top overlay HUD */}
        <div className="pointer-events-none absolute top-2 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-1.5 text-xs">
          <span
            className={`bg-ink/95 border px-2 py-0.5 font-extrabold ${
              effectiveTripped ? "border-error text-accent-2" : "border-ink-rule text-paper"
            }`}
          >
            {isPreviewMode
              ? `Preview: ${effectiveTripped ? "TRIPPED" : "ARMED"}`
              : activeScenario
                ? `Running: ${activeScenario}`
                : realTripped
                  ? `Breaker open: ${String(trippedCount)} asset`
                  : `Switchgear armed: ${String(assetCount)} assets`}
          </span>

          <div className="pointer-events-auto flex items-center gap-1.5">
            {webglAvailable && !contextLost && isOrbited ? (
              <button
                type="button"
                onClick={handleResetView}
                aria-label="Reset 3D camera view"
                className="inline-flex min-h-[44px] items-center gap-1 border border-ink-rule bg-ink px-2.5 py-1 text-xs text-paper-2 hover:border-paper hover:text-paper transition-colors duration-150"
              >
                <ArrowCounterClockwise size={13} weight="bold" aria-hidden="true" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() =>
                setPreviewTripped((prev) => {
                  const next = !(prev ?? realTripped);
                  return next === realTripped ? null : next;
                })
              }
              aria-pressed={isPreviewMode}
              className={`inline-flex min-h-[44px] items-center gap-1 border px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                effectiveTripped
                  ? "border-accent-2 bg-ink text-accent-2 hover:bg-accent-2 hover:text-ink"
                  : "border-ink-rule bg-ink text-paper hover:border-error hover:text-accent-2"
              }`}
            >
              {effectiveTripped ? (
                <ShieldCheck size={13} weight="bold" aria-hidden="true" />
              ) : (
                <Lightning size={13} weight="fill" aria-hidden="true" />
              )}
              <span>{effectiveTripped ? "Preview armed" : "Preview trip"}</span>
            </button>

            {webglAvailable && !contextLost ? (
              <button
                type="button"
                onClick={() => setMotionPaused((prev) => !prev)}
                aria-label={
                  motionPaused ? "Resume 3D quorum rig motion" : "Pause 3D quorum rig motion"
                }
                className={`inline-flex min-h-[44px] items-center gap-1 border px-2.5 py-1 text-xs transition-colors duration-150 ${
                  motionPaused
                    ? "border-accent bg-accent text-accent-ink"
                    : "border-ink-rule bg-ink text-paper hover:bg-accent hover:border-accent"
                }`}
              >
                {motionPaused ? (
                  <Play size={13} weight="bold" aria-hidden="true" />
                ) : (
                  <Pause size={13} weight="bold" aria-hidden="true" />
                )}
                <span>{motionPaused ? "Resume" : "Pause"}</span>
              </button>
            ) : null}
          </div>
        </div>

        {webglAvailable && !contextLost ? (
          <div className="pointer-events-none absolute bottom-1.5 left-2.5 right-2.5 flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>{motionPaused ? "Signal flow paused" : "Live signal flow"}</span>
            <span>Drag to orbit</span>
          </div>
        ) : null}
      </div>

      {/* Interactive 4-part anatomy selector */}
      <div className="border-t border-ink-rule bg-ink">
        <fieldset
          aria-label="Inspect circuit breaker anatomy parts"
          className="m-0 border-0 p-0 grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-ink-rule border-b border-ink-rule"
        >
          {ANATOMY_PARTS.map((part) => {
            const active = selectedPart === part.id;
            return (
              <button
                key={part.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectPart(part.id)}
                className={`min-h-[44px] px-1.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
                  active
                    ? "bg-accent text-accent-ink font-extrabold"
                    : "bg-ink text-paper-2 hover:bg-ink-2 hover:text-paper"
                }`}
              >
                {part.label}
              </button>
            );
          })}
        </fieldset>
        <p className="px-3 py-2 text-xs text-ink-muted leading-snug">
          <span className="font-extrabold text-paper">{activePartMeta?.label}:</span>{" "}
          {activePartMeta?.detail}
        </p>
      </div>
    </div>
  );
}
