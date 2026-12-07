import type { Speaker } from './store';

// PERIHELION: LAST LIGHT — an original story.
// The Lattice Key opens every colony's shields and jump gates. Tonight the relay's own test pilot,
// Dax Corren, stole it and ran, to sell it to Warlord Kael Voss. You are Nova. Get it back.
// Every act is a pursuit: the enemy is always ahead of you, never behind.

export const PREMISE = 'The Lattice Key opens every colony’s shields and jump gates. Tonight the relay’s own test pilot, Dax Corren, stole it and ran to sell it to Warlord Kael Voss. You are Nova. Get it back.';

export const SPEAKERS: Record<Speaker, { name: string; role: string; color: string }> = {
  HALE: { name: 'Cmdr. Aris Hale', role: 'Relay Control', color: '#67e8f9' },
  JUNO: { name: 'Juno Reyes', role: 'Wingman', color: '#86efac' },
  DAX: { name: 'Dax Corren', role: 'Traitor', color: '#fbbf24' },
  VOSS: { name: 'Kael Voss', role: 'Obsidian Armada', color: '#fb7185' },
};

// Each character's Kokoro voice. The lines are performed with Chatterbox (for emotion), cloning these voices
// (see Assets in the README and public/voice/CREDITS.txt)
export const VOICE_CAST: Record<Speaker, { voice: string; speed: number; lang: string }> = {
  HALE: { voice: 'bm_george', speed: 1.0, lang: 'en-gb' },
  JUNO: { voice: 'af_heart', speed: 1.05, lang: 'en-us' },
  DAX: { voice: 'am_michael', speed: 1.06, lang: 'en-us' },
  VOSS: { voice: 'am_fenrir', speed: 0.9, lang: 'en-us' },
};

export type LocationId = 'relay' | 'cinder' | 'belt';
export const LOCATION_INFO: Record<LocationId, { name: string; blurb: string }> = {
  relay: { name: 'Perihelion Relay', blurb: 'Home. The last link to the outer colonies.' },
  cinder: { name: 'Cinder Expanse', blurb: 'A burning nebula where the Armada stages its fleet.' },
  belt: { name: 'Kepler Belt', blurb: 'An old mining belt, cut through by a narrow trench.' },
};
// Where each act takes place, in order: you jump between them
export const ACT_LOCATION: LocationId[] = ['relay', 'cinder', 'belt'];

export const ACTS = [
  { title: 'ACT I · THE TRAITOR', objective: 'Chase down Dax Corren before he escapes with the Lattice Key', target: 'DAX CORREN' },
  { title: 'ACT II · THE COURIER', objective: 'Catch the gunship towing the key before it reaches Voss', target: 'ARMADA GUNSHIP' },
  { title: 'ACT III · THE TRENCH', objective: 'Run Kael Voss down the trench and take back the key', target: 'KAEL VOSS' },
];

type Line = [Speaker, string];

export const LINES = {
  // ---- Act I: the traitor ----
  act1Intro: [
    ['HALE', 'All stations, lockdown! The vault has been breached. The Lattice Key is gone.'],
    ['DAX', 'Sorry, Commander. Voss pays better than the colonies ever did.'],
    ['HALE', 'That’s Dax Corren. He’s running for the asteroid lane. Nova, get after him!'],
    ['JUNO', 'On your wing, Nova. Stay on his tail, and if he pulls away, hit the boost.'],
  ],
  act1Start: [['JUNO', 'Hold W for thrust and fly with the mouse. Shift is your boost. Just don’t lose him.']],
  act1Rocks: [['JUNO', 'He’s taking us through the asteroids! Shoot them or fly round them.']],
  act1Escort: [
    ['HALE', 'Two raiders just dropped in ahead of him. Voss sent him an escort.'],
    ['JUNO', 'Take them out, they’re shooting back!'],
  ],
  act1Hit: [['JUNO', 'Careful! Every rock you hit slows us down.']],
  act1Lose: [['HALE', 'He’s pulling away! Boost, Nova!']],
  act1Taunt: [
    ['DAX', 'Back off, Nova! I don’t want to kill you.'],
    ['JUNO', 'He’s dropping mines! Steer clear of the red lights.'],
  ],
  act1Plead: [
    ['DAX', 'You don’t get it! The colonies are finished either way!'],
    ['HALE', 'You made your choice, Dax. Bring him down, Nova.'],
  ],
  act1End: [
    ['DAX', 'You’re too late, Nova. It’s already gone.'],
    ['JUNO', 'He launched a courier pod before he blew. It just jumped!'],
    ['HALE', 'The key’s in that pod, and it’s heading for the Cinder Expanse. That’s where Voss keeps his fleet.'],
    ['VOSS', 'Thank you for the key, Dax. Relay Control, your colonies belong to me now.'],
  ],
  act1Jump: [['JUNO', 'Course plotted for the Cinder Expanse. Punch it!']],

  // ---- Act II: the courier ----
  act2Intro: [
    ['HALE', 'There’s the pod. A gunship has it in tow, running for Voss through the Armada fleet.'],
    ['JUNO', 'If it reaches him, the key is gone for good. We have to catch it first!'],
  ],
  act2Start: [['JUNO', 'That gunship is fast. Boost when you can, and stay out of its fire.']],
  act2Fighters: [['JUNO', 'Fighters forming up on the gunship. Thin them out!']],
  act2Flak: [['HALE', 'You’re coming up on a dreadnought. Its guns are opening up. Keep moving!']],
  act2Lose: [['HALE', 'The gunship’s getting away! Close the gap!']],
  act2Half: [['VOSS', 'Persistent, aren’t you? It won’t save your colonies.']],
  act2End: [
    ['JUNO', 'The gunship’s breaking up! The pod is tumbling free!'],
    ['VOSS', 'I’ll take that.'],
    ['JUNO', 'That’s Voss himself! He grabbed the key, and he’s jumping to the Kepler Belt!'],
    ['HALE', 'Then it ends there. Go get him, Nova.'],
  ],
  act2Jump: [['JUNO', 'Kepler Belt. Hang on!']],

  // ---- Act III: the trench ----
  act3Intro: [
    ['VOSS', 'You followed me into the Belt? You’ll smear yourself across these rocks, pilot.'],
    ['JUNO', 'He’s diving into the old mining trench. Stay on him!'],
  ],
  act3Start: [['HALE', 'Stay with him through the trench. Throttle up, and boost whenever he pulls away.']],
  act3Mines: [['JUNO', 'Mines ahead! Steer around the red lights!']],
  act3Lose: [['HALE', 'He’s pulling away! Close the distance!']],
  act3Aces: [
    ['VOSS', 'Black Talons, form on me. End this.'],
    ['JUNO', 'Two Black Talon aces with him. These ones are good, Nova!'],
  ],
  act3Desperate: [
    ['VOSS', 'You will never take that key back!'],
    ['HALE', 'His shields are failing. Finish it!'],
  ],
  act3End: [
    ['VOSS', 'No. Not like this!'],
    ['JUNO', 'Voss is down! I’ve got the key’s beacon. Pulling it in now.'],
    ['HALE', 'The key is safe, and so are the colonies. Come home, Nova.'],
  ],

  playerHurt: [['JUNO', 'You’re hit bad, Nova! Grab a repair crystal, the green ones!']],
} satisfies Record<string, Line[]>;

export type LineKey = keyof typeof LINES;

// Every line has a recorded voice-over at /voice/<key>_<index>.m4a
export const VOICE_ID = new Map<string, string>();
for (const [key, lines] of Object.entries(LINES) as [string, Line[]][]) lines.forEach(([, text], i) => VOICE_ID.set(text, `${key}_${i}`));
