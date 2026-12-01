import { useEffect, useRef } from 'react';

import front_image_url from '@/assets/peng_front.png';
import side_image_url from '@/assets/peng_side.png';

/**
 * 对话页背景：粒子化的大鹏在聊天区背后飞行。
 *
 * - 横飞用侧影，竖飞用正面，两套剪影按航向自动切换
 * - 尺寸跟随容器，简洁页和工作区聊天区的比例不同也能自适应
 * - 背景用途：透明度调低、帧率限制在 30fps、页面不可见时暂停
 * - 鼠标划过时粒子会被轻轻推开；系统开启「减少动态效果」时只画一帧
 */

type Kind = 'side' | 'front';

type Particle = {
  ox: number;
  oy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  phase: number;
  z: number;
};

type Bounds = { left: number; right: number; top: number; bottom: number };

type Model = {
  kind: Kind;
  particles: Particle[];
  bounds: Bounds;
  center: { x: number; y: number };
  radius: number;
  tail_lean_x: number;
  solid_mode: boolean;
};

type Flight = {
  kind: Kind;
  start: { x: number; y: number };
  end: { x: number; y: number };
  start_at: number;
  duration: number;
  angle: number;
  dir_x: number;
  dir_y: number;
  mirror: number;
  speed: number;
  prev_rotation: number;
  base_rotation: number;
};

const SETTINGS = {
  gap: 6,
  dot_size: 2.4,
  flight_duration_min: 16000,
  flight_duration_max: 24000,
  flight_gap_min: 1200,
  flight_gap_max: 2200,
  trail_lag: 0.9,
  turn_duration: 1400,
  flap_speed: 2.2,
  flap_amplitude: 40,
  wing_tip_bend: 16,
  wing_tip_lag: 0.8,
  body_bob: 5,
  wave_speed: 2.0,
  wave_length: 3.0,
  wave_amplitude: 30,
  micro_amplitude: 0.4,
  depth_amount: 200,
  depth_jitter: 16,
  focal_length: 650,
  mouse_radius: 110,
  mouse_strength: 1.1,
  return_ease: 0.045,
  friction: 0.92,
  background_alpha: 0.5,
  solid_color: '#8ec5ff',
};

function smoothstep(a: number, b: number, value: number): number {
  const x = Math.min(1, Math.max(0, (value - a) / (b - a)));
  return x * x * (3 - 2 * x);
}

function load_image(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  });
}

export default function PengBackground({ className }: { className?: string }) {
  const container_ref = useRef<HTMLDivElement | null>(null);
  const canvas_ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = container_ref.current;
    const canvas = canvas_ref.current;
    if (!container || !canvas) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const offscreen = document.createElement('canvas');
    const offctx = offscreen.getContext('2d', { willReadFrequently: true });
    if (!offctx) return undefined;

    // 闭包里 TS 不会保留上面的空值收窄，这里起非空别名
    const context: CanvasRenderingContext2D = ctx;
    const off_context: CanvasRenderingContext2D = offctx;
    const host: HTMLDivElement = container;
    const canvas_element: HTMLCanvasElement = canvas;

    const images: Partial<Record<Kind, HTMLImageElement>> = {};
    let active: Model | null = null;
    let flight: Flight | null = null;
    let next_flight_at = 0;
    let snap_particles = true;
    let last_rotation = 0;
    let raf = 0;
    let stopped = false;
    let last_frame_at = 0;
    let view = { w: 0, h: 0 };
    let dpr = 1;
    const mouse = { x: -9999, y: -9999, active: false };

    const reduced_motion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    function resize() {
      const rect = host.getBoundingClientRect();
      view = { w: Math.max(1, rect.width), h: Math.max(1, rect.height) };
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas_element.width = Math.floor(view.w * dpr);
      canvas_element.height = Math.floor(view.h * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function build_model(kind: Kind) {
      const image = images[kind];
      if (!image) return;
      const natural_w = image.naturalWidth || 480;
      const natural_h = image.naturalHeight || 480;

      const display = Math.min(view.w * 0.92, view.h * 0.92, 900);
      const scale = display / Math.max(natural_w, natural_h);
      const draw_w = natural_w * scale;
      const draw_h = natural_h * scale;
      const offset_x = (view.w - draw_w) / 2;
      const offset_y = (view.h - draw_h) / 2;

      offscreen.width = natural_w;
      offscreen.height = natural_h;
      off_context.clearRect(0, 0, natural_w, natural_h);
      off_context.drawImage(image, 0, 0, natural_w, natural_h);

      let data: Uint8ClampedArray;
      try {
        data = off_context.getImageData(0, 0, natural_w, natural_h).data;
      } catch {
        return;
      }

      const step = SETTINGS.gap;
      const particles: Particle[] = [];
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      let sum_x = 0;
      let sum_y = 0;

      for (let y = 0; y < natural_h; y += step) {
        for (let x = 0; x < natural_w; x += step) {
          const index = (y * natural_w + x) * 4;
          if (data[index + 3] < 128) continue;
          const ox = offset_x + x * scale;
          const oy = offset_y + y * scale;
          left = Math.min(left, ox);
          right = Math.max(right, ox);
          top = Math.min(top, oy);
          bottom = Math.max(bottom, oy);
          sum_x += ox;
          sum_y += oy;
          particles.push({
            ox, oy, x: ox, y: oy, vx: 0, vy: 0,
            color: `rgb(${data[index]}, ${data[index + 1]}, ${data[index + 2]})`,
            phase: (x * 0.7 + y * 1.3) * 0.01,
            z: 0,
          });
        }
      }

      const center = { x: sum_x / Math.max(1, particles.length), y: sum_y / Math.max(1, particles.length) };
      let radius = 0;
      for (const p of particles) {
        const dx = p.ox - center.x;
        const dy = p.oy - center.y;
        radius = Math.max(radius, Math.sqrt(dx * dx + dy * dy));
      }
      for (const p of particles) {
        const dx = p.ox - center.x;
        const dy = p.oy - center.y;
        const r = Math.sqrt(dx * dx + dy * dy) / Math.max(1, radius);
        p.z = r * SETTINGS.depth_amount + (Math.random() * 2 - 1) * SETTINGS.depth_jitter;
      }

      let tail_lean_x = 0;
      if (kind === 'front') {
        let sum = 0;
        let count = 0;
        for (const p of particles) {
          const u = (p.oy - top) / Math.max(1, bottom - top);
          if (u > 0.85) {
            sum += p.ox - center.x;
            count += 1;
          }
        }
        tail_lean_x = count > 0 ? sum / count : 0;
      }

      active = {
        kind,
        particles,
        bounds: { left, right, top, bottom },
        center,
        radius,
        tail_lean_x,
        solid_mode: particles.length > 2000,
      };
      snap_particles = true;
    }

    function start_flight(now: number) {
      const horizontal = Math.random() < 0.5;
      const slope = (Math.random() * 2 - 1) * 0.28;
      const theta = horizontal
        ? (Math.random() < 0.5 ? 0 : Math.PI) + slope
        : (Math.random() < 0.5 ? -Math.PI / 2 : Math.PI / 2) + slope;
      const dir_x = Math.cos(theta);
      const dir_y = Math.sin(theta);
      const kind: Kind = horizontal ? 'side' : 'front';
      if (!active || active.kind !== kind) build_model(kind);
      if (!active) return;

      const mirror = kind === 'side' ? (dir_x >= 0 ? 1 : -1) : 1;
      const perp_x = -dir_y;
      const perp_y = dir_x;
      const offset = (Math.random() * 2 - 1) * 0.28 * Math.min(view.w, view.h) * 0.5;
      const path_x = view.w / 2 + perp_x * offset;
      const path_y = view.h / 2 + perp_y * offset;
      const duration = SETTINGS.flight_duration_min
        + Math.random() * (SETTINGS.flight_duration_max - SETTINGS.flight_duration_min);

      const base_margin = active.radius + SETTINGS.flap_amplitude + SETTINGS.wave_amplitude + 60;
      let margin = base_margin;
      let start = { x: 0, y: 0 };
      let end = { x: 0, y: 0 };
      let distance = 0;
      for (let iteration = 0; iteration < 3; iteration += 1) {
        const left = -margin;
        const right = view.w + margin;
        const top = -margin;
        const bottom = view.h + margin;
        const t_x = dir_x > 0 ? (right - path_x) / dir_x : dir_x < 0 ? (left - path_x) / dir_x : Infinity;
        const t_y = dir_y > 0 ? (bottom - path_y) / dir_y : dir_y < 0 ? (top - path_y) / dir_y : Infinity;
        const t_exit = Math.min(t_x, t_y);
        start = { x: path_x - dir_x * t_exit, y: path_y - dir_y * t_exit };
        end = { x: path_x + dir_x * t_exit, y: path_y + dir_y * t_exit };
        distance = Math.hypot(end.x - start.x, end.y - start.y);
        margin = base_margin + (distance / duration) * SETTINGS.trail_lag;
      }

      flight = {
        kind,
        start,
        end,
        start_at: now,
        duration,
        angle: theta,
        dir_x,
        dir_y,
        mirror,
        speed: distance / duration,
        prev_rotation: last_rotation,
        base_rotation: kind === 'side' ? dir_y * 0.5 * mirror : theta + Math.PI / 2,
      };
      next_flight_at = now + duration
        + SETTINGS.flight_gap_min
        + Math.random() * (SETTINGS.flight_gap_max - SETTINGS.flight_gap_min);
      snap_particles = true;
    }

    function draw(now_ms: number) {
      const t = now_ms * 0.001;
      context.clearRect(0, 0, view.w, view.h);
      if (!flight || now_ms >= next_flight_at) start_flight(now_ms);
      if (!active || !flight) return;

      const model = active;
      const current_flight = flight;
      const particles = model.particles;
      const { bounds, center } = model;
      const span_x = Math.max(1, bounds.right - bounds.left);
      const span_y = Math.max(1, bounds.bottom - bounds.top);

      const progress = Math.min(1, Math.max(0, (now_ms - current_flight.start_at) / current_flight.duration));
      const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
      const flight_x = current_flight.start.x + (current_flight.end.x - current_flight.start.x) * eased;
      const flight_y = current_flight.start.y + (current_flight.end.y - current_flight.start.y) * eased;

      const turn_progress = Math.min(1, Math.max(0, (now_ms - current_flight.start_at) / SETTINGS.turn_duration));
      const turn_eased = turn_progress * turn_progress * (3 - 2 * turn_progress);
      let delta_rotation = (current_flight.base_rotation - current_flight.prev_rotation) % (Math.PI * 2);
      if (delta_rotation > Math.PI) delta_rotation -= Math.PI * 2;
      if (delta_rotation < -Math.PI) delta_rotation += Math.PI * 2;
      const rotation = current_flight.prev_rotation + delta_rotation * turn_eased
        + Math.sin(t * 0.9) * 0.03;
      last_rotation = rotation;
      const cos_r = Math.cos(rotation);
      const sin_r = Math.sin(rotation);

      const yaw_angle = Math.sin(t * 0.6 + 0.5) * 0.1;
      const pitch_angle = Math.sin(t * 0.45 + 1.1) * 0.07;
      const yaw_cos = Math.cos(yaw_angle);
      const yaw_sin = Math.sin(yaw_angle);
      const pitch_cos = Math.cos(pitch_angle);
      const pitch_sin = Math.sin(pitch_angle);

      const flap_phase = t * SETTINGS.flap_speed;
      const flap_wave = Math.sin(flap_phase);
      const mouse_radius_sq = SETTINGS.mouse_radius * SETTINGS.mouse_radius;

      if (model.solid_mode) context.fillStyle = SETTINGS.solid_color;

      for (const p of particles) {
        const lx = p.ox - center.x;
        const ly = p.oy - center.y;
        const u = current_flight.kind === 'front'
          ? (p.oy - bounds.top) / span_y
          : (bounds.right - p.ox) / span_x;

        const wing_span = current_flight.kind === 'front'
          ? Math.min(1, Math.abs(lx) / Math.max(1, model.radius * 0.85))
          : smoothstep(0, 1, (center.y - p.oy) / (span_y * 0.5));

        const wing_flap = flap_wave * SETTINGS.flap_amplitude * Math.pow(wing_span, 1.3);
        const tip_bend = Math.sin(flap_phase - SETTINGS.wing_tip_lag)
          * SETTINGS.wing_tip_bend * Math.pow(wing_span, 2.2);
        const body_bob = -flap_wave * SETTINGS.body_bob;

        const wave_amp = SETTINGS.wave_amplitude * smoothstep(0.2, 1.0, u);
        const wave_value = Math.sin(t * SETTINGS.wave_speed - u * SETTINGS.wave_length) * wave_amp;
        const wave_x = current_flight.kind === 'front' ? wave_value : wave_value * 0.15;
        const wave_y = current_flight.kind === 'front' ? wave_value * 0.15 : wave_value;

        const lean_weight = current_flight.kind === 'front' ? smoothstep(0.5, 0.78, u) : 0;
        const lean_x = -model.tail_lean_x * lean_weight;

        const micro_x = Math.sin(t * 0.6 + p.phase * 5) * SETTINGS.micro_amplitude;
        const micro_y = Math.cos(t * 0.5 + p.phase * 7) * SETTINGS.micro_amplitude;

        let local_x = lx + wave_x + lean_x + micro_x;
        let local_y = ly - wing_flap + tip_bend + wave_y + body_bob + micro_y;
        let local_z = p.z;
        local_x *= current_flight.mirror;

        const yawed_x = local_x * yaw_cos + local_z * yaw_sin;
        local_z = -local_x * yaw_sin + local_z * yaw_cos;
        local_x = yawed_x;
        const pitched_y = local_y * pitch_cos - local_z * pitch_sin;
        local_z = local_y * pitch_sin + local_z * pitch_cos;
        local_y = pitched_y;

        const perspective = SETTINGS.focal_length / (SETTINGS.focal_length + Math.max(-300, local_z));
        const projected_x = local_x * perspective;
        const projected_y = local_y * perspective;

        const trail = SETTINGS.trail_lag * u * current_flight.speed;
        const target_x = flight_x + projected_x * cos_r - projected_y * sin_r
          - current_flight.dir_x * trail;
        const target_y = flight_y + projected_x * sin_r + projected_y * cos_r
          - current_flight.dir_y * trail;

        if (mouse.active) {
          const dx = p.x - mouse.x;
          const dy = p.y - mouse.y;
          const dist_sq = dx * dx + dy * dy;
          if (dist_sq < mouse_radius_sq) {
            const d = Math.sqrt(dist_sq) || 1;
            const falloff = 1 - d / SETTINGS.mouse_radius;
            const force = falloff * falloff * falloff * SETTINGS.mouse_strength;
            p.vx += (dx / d) * force - (dy / d) * force * 0.45;
            p.vy += (dy / d) * force + (dx / d) * force * 0.45;
          }
        }

        if (snap_particles) {
          p.x = target_x;
          p.y = target_y;
          p.vx = 0;
          p.vy = 0;
        } else {
          p.vx += (target_x - p.x) * SETTINGS.return_ease;
          p.vy += (target_y - p.y) * SETTINGS.return_ease;
          p.vx *= SETTINGS.friction;
          p.vy *= SETTINGS.friction;
          p.x += p.vx;
          p.y += p.vy;
        }

        if (!model.solid_mode) context.fillStyle = p.color;
        // 背景用途：整体压暗，深度越远越暗
        const depth_alpha = (0.35 + 0.65 / (1 + (p.z * p.z) / (SETTINGS.depth_amount * SETTINGS.depth_amount)))
          * (0.55 + 0.45 * perspective)
          * SETTINGS.background_alpha;
        context.globalAlpha = depth_alpha;
        const size = SETTINGS.dot_size * (0.72 + 0.38 * perspective);
        context.fillRect(p.x, p.y, size, size);
      }

      snap_particles = false;
      context.globalAlpha = 1;
    }

    function loop(now_ms: number) {
      if (stopped) return;
      raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      // 背景限制在 30fps，省电也省 CPU
      if (now_ms - last_frame_at < 33) return;
      last_frame_at = now_ms;
      draw(now_ms);
    }

    function handle_mouse(event: MouseEvent) {
      const rect = host.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside) {
        mouse.active = false;
        return;
      }
      mouse.x = event.clientX - rect.left;
      mouse.y = event.clientY - rect.top;
      mouse.active = true;
    }

    function handle_leave() {
      mouse.active = false;
    }

    const resize_observer = new ResizeObserver(() => {
      const previous_w = view.w;
      const previous_h = view.h;
      resize();
      if (Math.abs(view.w - previous_w) > 2 || Math.abs(view.h - previous_h) > 2) {
        if (active) build_model(active.kind);
        flight = null;
      }
    });

    window.addEventListener('mousemove', handle_mouse, { passive: true });
    window.addEventListener('mouseout', handle_leave);

    resize();
    resize_observer.observe(host);

    let started = false;
    Promise.all([load_image(side_image_url), load_image(front_image_url)])
      .then(([side, front]) => {
        if (stopped) return;
        images.side = side;
        images.front = front;
        build_model(Math.random() < 0.5 ? 'side' : 'front');
        start_flight(performance.now());
        started = true;
        if (reduced_motion) {
          // 减少动态效果：只画一帧静态画面
          draw(performance.now());
        } else {
          raf = requestAnimationFrame(loop);
        }
      })
      .catch(() => {
        // 图片加载失败时静默退出，背景留空
      });

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      resize_observer.disconnect();
      window.removeEventListener('mousemove', handle_mouse);
      window.removeEventListener('mouseout', handle_leave);
      void started;
    };
  }, []);

  return (
    <div ref={container_ref} className={className} aria-hidden="true">
      <canvas ref={canvas_ref} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
