// The library the App Store screenshots were taken over (archive/ios/Chalk/Chalk/Screenshots/ScreenshotLibrary.swift),
// as a backup: half a year of lifting and erg training. Every number is worked out from the day, never random.
const zones = [128, 145, 158, 170], count = 182;
const repCounts = [5, 8, 3, 10, 6, 12, 2, 8, 4, 5, 1, 10, 7, 9, 11, 6];

export function sampleLibrary(now = new Date()) {
  let last = 0;
  const id = () => `00000000-0000-4000-8000-${(++last).toString(16).toUpperCase().padStart(12, '0')}`;
  const date = (daysAgo, minute) => {
    if (daysAgo === 0) return new Date(now.getTime() + (minute - 90) * 60_000).toISOString();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 18, minute).toISOString();
  };
  const progress = daysAgo => 1 - daysAgo / count;
  const days = (every, offset) => Array.from({ length: count + 1 }, (_, i) => count - i).filter(d => (d + offset) % every === 0);

  const gym = { id: id(), name: 'Riverside' };
  const group = half => (name, sortIndex) => ({ id: id(), name, sortIndex, half });
  const [compound, legs, push, pull] = ['Compound', 'Legs', 'Push', 'Pull'].map(group('strength'));
  const [treadmills, rowing, bikes] = ['Treadmills', 'Rowing & Ski', 'Bikes'].map(group('endurance'));

  const lift = (name, group, from, to, offset, machine) => {
    const entries = days(4, offset).flatMap((daysAgo, session) => [0, 1].map(set => {
      const reps = repCounts[(session + offset * 5 + set * 7) % repCounts.length];
      const effort = 0.9 + 0.025 * ((session * 7 + set * 3) % 4);
      const weight = Math.round((from + (to - from) * progress(daysAgo)) / (1 + reps / 30) * effort / 2.5) * 2.5;
      return { id: id(), reps, weight, date: date(daysAgo, set * 6) };
    }));
    return machine
      ? { id: id(), name, kind: 'gymBound', group: group.id, machines: [{ id: id(), label: machine, gym: gym.id, entries }] }
      : { id: id(), name, kind: 'freeWeight', group: group.id, entries };
  };
  const piece = (duration, zone, from, to, times = 1) => ({ duration, zone, from, to, times });
  const erg = (visits, every, offset, { step, hardness }, incline = 0) => {
    const on = days(every, offset);
    return on.flatMap((daysAgo, visit) => {
      let minute = 0;
      return visits[(on.length - 1 - visit) % visits.length].flatMap(p => Array.from({ length: p.times }, (_, repeat) => {
        const wobble = ((visit * 5 + repeat * 3) % 5 - 2) * 0.01;
        const intensity = Math.round((p.from + (p.to - p.from) * progress(daysAgo)) * (1 + wobble * hardness) / step) * step;
        const averageHeartRate = zones[p.zone - 2] + 3 + (visit + repeat) % 6;
        const entry = {
          id: id(), duration: p.duration, intensity: Number(intensity.toFixed(3)), incline: incline || undefined, averageHeartRate,
          peakHeartRate: averageHeartRate + 5 + (visit + repeat) % 5, date: date(daysAgo, minute),
        };
        minute += Math.floor(p.duration / 60) + 2;
        return entry;
      }));
    });
  };
  const bike = (name, every, offset, from, to) => ({
    id: id(), name, kind: 'freeWeight', unit: 'watts', group: bikes.id,
    entries: erg([[piece(2400, 2, from, to)], [piece(240, 4, from * 1.5, to * 1.5, 4)], [piece(60, 5, from * 2.4, to * 2.4, 5)]],
      every, offset, { step: 1, hardness: 1 }),
  });

  const exercises = [
    { ...lift('Bench Press', compound, 92, 104, 0), goalReps: 5, goalWeight: 92.5, goalSetAt: date(42, 0) },
    lift('Back Squat', compound, 120, 136, 1), lift('Deadlift', compound, 150, 167, 2), lift('Overhead Press', compound, 55, 62, 3),
    lift('Romanian Deadlift', legs, 110, 122, 3), lift('Leg Press', legs, 200, 232, 1, 'Plate-loaded'), lift('Leg Curl', legs, 55, 63, 2, 'Seated'),
    lift('Incline Dumbbell Press', push, 34, 39, 2), lift('Chest Press', push, 80, 91, 0, 'Plate-loaded'),
    lift('Barbell Row', pull, 85, 96, 1), lift('Lat Pulldown', pull, 70, 81, 3, 'Cable stack'), lift('Seated Cable Row', pull, 70, 79, 0, 'Cable stack'),
    {
      id: id(), name: 'Treadmill', kind: 'gymBound', unit: 'speed', group: treadmills.id,
      machines: [{
        id: id(), label: 'Upstairs', gym: gym.id,
        goalZone: 4, goalDuration: 360, goalIntensity: 14.6, goalIncline: 1, goalSetAt: date(35, 0),
        entries: erg([
          [piece(600, 2, 10, 10.6), piece(360, 4, 13.4, 14.2, 3)], [piece(1800, 2, 9.8, 10.4)],
          [piece(600, 2, 10, 10.6), piece(240, 4, 13.9, 14.7, 4)], [piece(1200, 3, 11.4, 12.1), piece(60, 5, 16.8, 17.6, 6)],
          [piece(2700, 2, 9.6, 10.2)], [piece(600, 3, 11.8, 12.5), piece(120, 5, 16, 16.9, 4)], [piece(1200, 2, 10.1, 10.7)],
          [piece(600, 2, 10, 10.6), piece(480, 4, 13.1, 13.8, 2)], [piece(180, 4, 14.2, 15, 5), piece(180, 5, 15.4, 16.2)],
        ], 4, 3, { step: 0.1, hardness: 1 }, 1),
      }],
    },
    {
      id: id(), name: 'Rower', kind: 'freeWeight', unit: 'split', group: rowing.id,
      entries: erg([
        [piece(1800, 2, 129, 125)], [piece(240, 4, 113, 109, 4)], [piece(1200, 3, 121, 117.5)], [piece(480, 4, 116, 112, 2)],
        [piece(60, 5, 103, 99.5, 6)],
      ], 5, 3, { step: 0.1, hardness: -1 }),
    },
    bike('Bike', 6, 3, 170, 188), bike('Air Bike', 9, 4, 240, 262),
  ];
  return JSON.stringify({
    format: 'Chalk backup', version: 3, madeAt: now.toISOString(), settings: { heartRateZones: zones, weightUnit: 'kg', distanceUnit: 'km' },
    groups: [compound, legs, push, pull, treadmills, rowing, bikes], gyms: [gym], exercises,
  });
}
