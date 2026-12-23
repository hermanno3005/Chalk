import type { Gym, Machine } from './graph';
import { gymsByRecency, machinesByRecency } from './recency';

export interface MenuSection { id: string; gym: Gym | null; title: string; machines: Machine[]; isArchived: boolean }

/** Machines by gym: the current gym, the rest by recency, those with no gym, then archived ones as one. */
export function machineMenu(machines: Machine[], currentGymID: string | null = null, including: Gym[] = []): MenuSection[] {
  const gyms = new Set<Gym>(including);
  for (const machine of machines) if (machine.gym) gyms.add(machine.gym);
  const ordered = gymsByRecency([...gyms], currentGymID);
  const at = (gym: Gym) => machines.filter(m => m.gym === gym);

  const sections: MenuSection[] = ordered.filter(g => !g.isArchived).map(gym =>
    ({ id: gym.id, gym, title: gym.name, machines: machinesByRecency(at(gym)), isArchived: false }));
  const gymless = machines.filter(m => !m.gym);
  if (gymless.length) {
    sections.push({ id: 'none', gym: null, title: 'No gym', machines: machinesByRecency(gymless), isArchived: false });
  }
  const archived = ordered.filter(g => g.isArchived).flatMap(at);
  if (archived.length) {
    sections.push({ id: 'archived', gym: null, title: 'Archived', machines: machinesByRecency(archived), isArchived: true });
  }
  return sections;
}
