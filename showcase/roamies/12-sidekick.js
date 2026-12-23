// The chosen sidekick: the LED matrix dither blob, without the drips, with the agent layer on top.
Roamie.register(Roamie.ditherKit({
  id: 'sidekick', label: 'Sidekick', matrix: true, pixel: 1.3, glow: 0.55, speed: 80,
  pal: [[4, 13, 20], [15, 66, 94], [41, 139, 192], [116, 217, 254], [223, 246, 255]],
  plugin: (kit) => Roamie.agentPlugin?.(kit) ?? null,
}));
