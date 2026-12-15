import { useEffect, useRef } from 'react';

interface AudioVisualizerProps {
  stream: MediaStream | null;
  active: boolean;
}

const BAR_COUNT = 52;

export default function AudioVisualizer({ stream, active }: AudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    let audioContext: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let frame = 0;
    let frequencyData = new Uint8Array(64);

    if (active && stream && typeof window.AudioContext !== 'undefined') {
      try {
        audioContext = new window.AudioContext();
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.82;
        source = audioContext.createMediaStreamSource(stream);
        source.connect(analyser);
        frequencyData = new Uint8Array(analyser.frequencyBinCount);
        void audioContext.resume().catch(() => undefined);
      } catch {
        analyser = null;
      }
    }

    const draw = () => {
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const pixelRatio = window.devicePixelRatio || 1;
      const pixelWidth = Math.round(bounds.width * pixelRatio);
      const pixelHeight = Math.round(bounds.height * pixelRatio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }

      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, bounds.width, bounds.height);
      if (analyser) analyser.getByteFrequencyData(frequencyData);

      const gap = 4;
      const barWidth = Math.max(2, (bounds.width - gap * (BAR_COUNT - 1)) / BAR_COUNT);
      const totalWidth = BAR_COUNT * barWidth + (BAR_COUNT - 1) * gap;
      const left = (bounds.width - totalWidth) / 2;
      const centerY = bounds.height / 2;
      const maxBarHeight = Math.max(8, bounds.height * 0.78);
      const gradient = context.createLinearGradient(0, centerY - maxBarHeight / 2, 0, centerY + maxBarHeight / 2);
      gradient.addColorStop(0, '#f3c782');
      gradient.addColorStop(0.5, '#d59a55');
      gradient.addColorStop(1, '#a56b3d');
      context.fillStyle = gradient;
      context.shadowColor = 'rgba(213, 154, 85, 0.45)';
      context.shadowBlur = active ? 12 : 4;

      for (let index = 0; index < BAR_COUNT; index += 1) {
        let level = 0.08 + Math.abs(Math.sin(index * 0.48)) * 0.12;
        if (analyser && frequencyData.length) {
          const ratio = index / Math.max(1, BAR_COUNT - 1);
          const bin = Math.min(frequencyData.length - 1, Math.floor(Math.pow(ratio, 1.6) * frequencyData.length));
          level = frequencyData[bin] / 255;
        }
        const height = Math.max(3, Math.min(maxBarHeight, 3 + level * maxBarHeight));
        const x = left + index * (barWidth + gap);
        const y = centerY - height / 2;
        context.beginPath();
        context.roundRect(x, y, barWidth, height, Math.min(barWidth / 2, 3));
        context.fill();
      }
      context.shadowBlur = 0;
    };

    const animate = () => {
      draw();
      if (active) frame = window.requestAnimationFrame(animate);
    };

    draw();
    if (active) frame = window.requestAnimationFrame(animate);
    window.addEventListener('resize', draw);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', draw);
      source?.disconnect();
      analyser?.disconnect();
      if (audioContext && audioContext.state !== 'closed') void audioContext.close();
    };
  }, [active, stream]);

  return <canvas ref={canvasRef} className="h-16 w-full" aria-hidden="true" />;
}
