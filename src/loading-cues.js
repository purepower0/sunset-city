// When things happen on the loading screen, in seconds of the theme track.
// The track is a steady 85 bpm: bars land on GRID + n * BAR. The drop is at 33.5 s (the user's cue).
export const BAR = 2.8235, GRID = 19.82;
export const TRACK = { src: 'assets/music/theme.m4a', start: 19, black: 33.2, drop: 33.5, loopAt: 33.5 + BAR * 39, loopTo: 33.5 };

// fx, fy: the face or focus, as a fraction of the picture. move: how the picture drifts.
export const CARDS = {
  andrew: { name: 'Andrew', fx: .52, fy: .09, move: 'in', side: 'left' },
  june: { name: 'June', fx: .56, fy: .07, move: 'drift', side: 'right' },
  vernon: { name: 'Vernon', fx: .40, fy: .12, move: 'out', side: 'right', glow: ['neon'] },
  pickett: { name: 'Pickett', fx: .50, fy: .08, move: 'in', side: 'left', glow: ['red', 'blue'] },
  toast: { name: 'Toast', fx: .52, fy: .08, move: 'drift', side: 'right', glow: ['flare'] },
  city: { name: '', fx: .55, fy: .25, move: 'out', glow: ['sun'] },
};
// first three cards, changing on the track's big hits, then black, then the drop
export const OPENING = [['andrew', 19], ['june', 22.63], ['vernon', 28.28]];
// after the drop: one card every two bars until the player starts
export const AFTER = ['pickett', 'toast', 'andrew', 'june', 'vernon', 'city'];
export const AFTER_FROM = GRID + BAR * 7, AFTER_EVERY = BAR * 2;

export const TIPS = [
  'Hold right click to aim. You can shoot from cars too.',
  'Police lose interest when they can\'t see you. Break their line of sight.',
  'Hold Space while turning at speed to slide the back of the car out.',
  'A smoking car is nearly done. A burning one is about to explode.',
  'One star, they want to arrest you. Two stars, they stop asking.',
  'If your car ends up on its roof, press R to flip it.',
  'Hold Shift to sprint.',
  'Frame rate low? Pause and pick a lower graphics setting.',
];
