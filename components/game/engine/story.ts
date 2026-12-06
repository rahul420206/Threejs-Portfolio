import type { Speaker } from './store';

// PERIHELION: LAST LIGHT — an original story.
// The Perihelion Relay is the only link between the outer colonies and the rest of humanity.
// Warlord Kael Voss of the Obsidian Armada wants it dark. You are Nova, the last pilot on station.

export const PREMISE = 'The Perihelion Relay is the only link between the outer colonies and the rest of humanity. Tonight, Warlord Kael Voss wants it dark. You are Nova, the last pilot on station.';

export const SPEAKERS: Record<Speaker, { name: string; role: string; color: string }> = {
  HALE: { name: 'Cmdr. Aris Hale', role: 'Relay Control', color: '#67e8f9' },
  JUNO: { name: 'Juno', role: 'Wingman', color: '#86efac' },
  VOSS: { name: 'Kael Voss', role: 'Obsidian Armada', color: '#fb7185' },
};

export type LocationId = 'relay' | 'cinder' | 'belt';
export const LOCATION_INFO: Record<LocationId, { name: string; blurb: string }> = {
  relay: { name: 'Perihelion Relay', blurb: 'Home. The last link to the outer colonies.' },
  cinder: { name: 'Cinder Expanse', blurb: 'A burning nebula where the Armada stages its fleet.' },
  belt: { name: 'Kepler Belt', blurb: 'A crowded asteroid belt. Easy to hide in, easy to die in.' },
};
// Where each act takes place, in order: you jump between them
export const ACT_LOCATION: LocationId[] = ['relay', 'relay', 'cinder', 'belt', 'relay'];

export const ACTS = [
  { title: 'ACT I · SCRAMBLE', objective: 'Destroy the raiders at the sensor buoys' },
  { title: 'ACT II · HOLD THE LINE', objective: 'Stop the bombers before they torpedo the relay' },
  { title: 'ACT III · DREAD SOVEREIGN', objective: 'Destroy the dreadnought’s shield generators' },
  { title: 'ACT IV · THE CHASE', objective: 'Chase Voss through the asteroid belt' },
  { title: 'ACT V · LAST LIGHT', objective: 'Destroy the reactor cores before the dreadnought rams the relay' },
];

type Line = [Speaker, string];

export const LINES: Record<string, Line[]> = {
  act1Start: [
    ['HALE', 'Nova, Relay Control. Raiders just tripped the sensor buoys. You’re the only bird we’ve got. Get out there.'],
    ['JUNO', 'Juno, on your wing. Steer with the mouse, fire in short bursts: the guns overheat. Hold W to throttle up.'],
  ],
  act1Spotted: [['HALE', 'There they are, and they\u2019re running! After them, Nova. Don\u2019t let them reach the buoys\u2019 data core.']],
  act1Hint: [['JUNO', 'Lead your target: aim at the little diamond, not the ship. Right-click fires missiles once you’re locked.']],
  act1Wave2: [['HALE', 'More raiders inbound on the buoys!']],
  act1End: [
    ['HALE', 'Buoys are clear. Wait... that was a scouting party.'],
    ['VOSS', 'Relay Control. This is Kael Voss of the Obsidian Armada. Your relay goes dark tonight. Stand down, and your people live.'],
    ['HALE', 'Not happening. Nova, bombers inbound. Get back to the relay!'],
  ],
  act2Start: [
    ['HALE', 'Three bombers with escorts. If their torpedoes reach us, we lose the relay.'],
    ['JUNO', 'Torpedoes are slow. If you can’t reach a bomber, shoot the torpedo down!'],
  ],
  act2Bomber: [['JUNO', 'Bomber down! Keep it up!']],
  act2Hit: [['HALE', 'We’re taking torpedo hits! Protect the relay!']],
  act2End: [
    ['HALE', 'Bombers down. Good work, Nova... Hold on. Massive hyperspace signature.'],
    ['VOSS', 'Brave little relay. Let’s see you stop a dreadnought.'],
  ],
  act2Jump: [['HALE', 'We traced the bombers\u2019 jump. They came from the Cinder Expanse. Take the fight to them, Nova.']],
  act3Start: [
    ['HALE', 'That’s the Dread Sovereign. Two shield generators on the forward hull power its shields. Knock them out!'],
    ['JUNO', 'Mind the flak turrets, and keep moving. I’ll cover you.'],
  ],
  act3Jam: [
    ['VOSS', 'Let’s take away your eyes.'],
    ['HALE', 'Your radar’s being jammed! Fly by sight until it clears!'],
  ],
  act3Gen: [['HALE', 'One generator down! One to go!']],
  act3End: [
    ['HALE', 'Shields are failing! Wait... a single fighter just launched from the hangar. It’s Voss!'],
    ['VOSS', 'Enough. I’ll deal with you myself.'],
    ['JUNO', 'He’s jumping to the Kepler Belt! Plotting a course. We follow him in!'],
  ],
  act4Start: [['JUNO', 'Stay on him! If he gets too far ahead we’ll lose him in the rocks.']],
  act4Taunt: [['VOSS', 'You’ll smear yourself across these rocks, pilot.']],
  act4Mines: [['JUNO', 'He’s dropping mines! Steer around the red lights!']],
  act4Lose: [['HALE', 'He’s pulling away! Close the distance!']],
  act4Turn: [
    ['VOSS', 'Talons, form on me. End this.'],
    ['JUNO', 'Two Black Talon aces with him. These ones are good, Nova!'],
  ],
  act4End: [
    ['VOSS', 'This isn’t over. Sovereign: jump to the relay and ram it.'],
    ['HALE', 'Nova, the dreadnought just jumped into our space! It’s heading for the relay. Come home, now!'],
  ],
  act5Arrive: [['HALE', 'There it is. It\u2019s coming straight for us.']],
  act5Start: [
    ['HALE', 'Its shields are down. Hit the two reactor cores amidships. You have two and a half minutes!'],
    ['JUNO', 'I’ll draw off the fighters. Go!'],
  ],
  act5Core: [['HALE', 'One core left!']],
  act5Boom: [['HALE', 'Reactor critical! It’s breaking up! Get clear!']],
  act5Voss: [
    ['VOSS', 'If I can’t have the relay... nobody will.'],
    ['JUNO', 'Voss is coming at you! Finish this, Nova!'],
  ],
  victory: [
    ['HALE', 'Voss is down. The relay is safe. The colonies can hear us, Nova. Come home.'],
  ],
  playerHurt: [['JUNO', 'You’re hit bad! Fly back to the relay and slow down: its repair drones will patch you up.']],
};
