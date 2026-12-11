import type { Speaker } from './store';

// PERIHELION: LAST LIGHT — an original story.
// The Lattice Key opens every colony's shields and jump gates. Tonight the relay's own test pilot,
// Dax Corren, stole it and ran, to sell it to Warlord Kael Voss. You are Nova. Get it back.
// Every act is a hunt: chase the villain; he calls in two lieutenants and runs; beat them both,
// then run him down. The finale is a race to the jump gate.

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
// Where each act takes place, in order: you travel between them through wormholes
export const ACT_LOCATION: LocationId[] = ['relay', 'cinder', 'belt', 'belt'];

export const ACTS = [
  { title: 'ACT I · THE TRAITOR', objective: 'Chase down Dax Corren before he escapes with the Lattice Key', target: 'DAX CORREN' },
  { title: 'ACT II · THE COURIER', objective: 'Catch the gunship carrying the key before it reaches Voss', target: 'ARMADA GUNSHIP' },
  { title: 'ACT III · THE TRENCH', objective: 'Run Kael Voss down the mining trench', target: 'KAEL VOSS' },
  { title: 'ACT IV · THE GATE', objective: 'Race Voss to the jump gate. First one through keeps the key', target: 'KAEL VOSS' },
];

// The two lieutenants each villain calls in to stop you. Beat both before you can go after him again.
export const LIEUTENANTS: { name: string; title: string; kind: 'heavy' | 'raider' | 'fighter' | 'ace'; hp: number }[][] = [
  [
    { name: 'ROOK', title: 'Bounty hunter', kind: 'heavy', hp: 170 },
    { name: 'VEX', title: 'Bounty hunter', kind: 'raider', hp: 140 },
  ],
  [
    { name: 'SABLE', title: 'Armada wing commander', kind: 'fighter', hp: 190 },
    { name: 'KORR', title: 'Armada wing commander', kind: 'heavy', hp: 210 },
  ],
  [
    { name: 'TALON ONE', title: 'Black Talon ace', kind: 'ace', hp: 230 },
    { name: 'TALON TWO', title: 'Black Talon ace', kind: 'ace', hp: 230 },
  ],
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
  act1TrainDone: [['JUNO', 'That’s everything. You’re ready, Nova. Now let’s catch him!']],
  act1Rocks: [['JUNO', 'He’s taking us through the asteroids! Shoot them or fly round them.']],
  act1Call: [
    ['DAX', 'Rook! Vex! Get this pilot off my tail, and the bonus is yours.'],
    ['JUNO', 'Two bounty hunters, coming in fast! And Dax is running!'],
    ['HALE', 'Take them out first, Nova. We’ll keep a lock on Dax.'],
  ],
  act1LtDown: [['JUNO', 'That’s one hunter down! One more!']],
  act1LtBoth: [['HALE', 'Both hunters are down. Dax’s trail is still warm. Go get him!']],
  act1Resume: [['DAX', 'You don’t give up, do you?']],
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
    ['JUNO', 'He launched a courier pod before he blew! A wormhole just opened in front of it!'],
    ['HALE', 'The key’s in that pod, and it’s heading for the Cinder Expanse. That’s where Voss keeps his fleet.'],
    ['VOSS', 'Thank you for the key, Dax. Relay Control, your colonies belong to me now.'],
  ],
  act1Portal: [
    ['HALE', 'That wormhole won’t stay open for long. Fly through it, Nova. Now!'],
    ['JUNO', 'Right behind you!'],
  ],

  // ---- Act II: the courier ----
  act2Intro: [
    ['HALE', 'There’s the pod. A gunship has it in tow, running for Voss through the Armada fleet.'],
    ['JUNO', 'If it reaches him, the key is gone for good. We have to catch it first!'],
  ],
  act2Start: [['JUNO', 'That gunship is fast. Boost when you can, and stay out of its fire.']],
  act2Fighters: [['JUNO', 'Fighters forming up on the gunship. Thin them out!']],
  act2Flak: [['HALE', 'You’re coming up on a dreadnought. Its guns are opening up. Keep moving!']],
  act2Call: [
    ['VOSS', 'Sable. Korr. That pilot does not reach my gunship.'],
    ['JUNO', 'Two Armada wing commanders! And the gunship’s breaking away!'],
    ['HALE', 'Clear them out first. We’ll keep tracking the gunship.'],
  ],
  act2LtDown: [['JUNO', 'Scratch one commander! One left!']],
  act2LtBoth: [['HALE', 'That’s both of them. The gunship’s still in range. After it!']],
  act2Lose: [['HALE', 'The gunship’s getting away! Close the gap!']],
  act2Half: [['VOSS', 'Persistent, aren’t you? It won’t save your colonies.']],
  act2End: [
    ['JUNO', 'The gunship’s breaking up! The pod is tumbling free!'],
    ['VOSS', 'I’ll take that.'],
    ['JUNO', 'That’s Voss himself! He grabbed the key, and he’s jumping to the Kepler Belt!'],
    ['HALE', 'Then it ends there. Go get him, Nova.'],
  ],
  act2Portal: [['JUNO', 'He left his wormhole open behind him. Follow him through!']],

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
  act3Call: [['HALE', 'He’s diving deeper into the trench. Deal with the Talons first!']],
  act3LtDown: [['JUNO', 'One Talon down! Watch the other one!']],
  act3LtBoth: [['HALE', 'Both Talons are down! Voss is wide open. Go!']],
  act3Desperate: [
    ['VOSS', 'You will never take that key back!'],
    ['HALE', 'His shields are failing. Finish it!'],
  ],
  act3Race: [
    ['VOSS', 'Enough! You want the key? Then race me for it.'],
    ['VOSS', 'My jump gate is open at the end of this trench. Once I’m through it, the key is gone for good.'],
    ['HALE', 'It’s a trick, but it’s the only way to stop him. Fly, Nova!'],
    ['JUNO', 'Beat him there and blow that gate. Guns and missiles on its core!'],
  ],

  // ---- Act IV: the race to the gate ----
  act4Start: [['JUNO', 'There’s his gate! Get there first and blow it up before he’s through!']],
  act4Ahead: [
    ['JUNO', 'You’re ahead! Don’t ease off now!'],
    ['HALE', 'Hold your line, Nova. You’ve got him.'],
  ],
  act4Behind: [
    ['JUNO', 'He’s ahead! Boost, and mind the rocks!'],
    ['VOSS', 'Keep up, pilot. Or don’t.'],
  ],
  act4Taunt: [['VOSS', 'The colonies were never yours to protect.']],
  act4Final: [['HALE', 'Last stretch! Everything you’ve got!']],
  act4Win: [
    ['VOSS', 'No. Not like this!'],
    ['JUNO', 'The gate’s gone! He flew straight into the blast.'],
    ['JUNO', 'I’ve got the key’s beacon. Pulling it in now.'],
    ['HALE', 'The key is safe, and so are the colonies. Come home, Nova.'],
  ],
  act4Lose: [['VOSS', 'Too slow, pilot. The key is mine.']],

  playerHurt: [['JUNO', 'You’re hit bad, Nova! Grab a repair crystal, the green ones!']],

  // ---- Radio chatter: pools, so nothing repeats too often ----
  // A lieutenant has dropped in behind you: brake, let him overshoot, then shoot him
  ltTail: [
    ['JUNO', 'He’s on your tail! Hit the brakes and let him overshoot!'],
    ['HALE', 'Brake, Nova! Let him fly past you, then take the shot!'],
    ['JUNO', 'Bandit behind you! Slow down, make him pass!'],
  ],
  ltPassed: [
    ['JUNO', 'He overshot! He’s right in front of you!'],
    ['JUNO', 'Now! He’s in your sights!'],
  ],
  lose: [
    ['JUNO', 'Don’t let him get away! Hit the boost!'],
    ['HALE', 'You’re losing him, Nova. Close the gap!'],
    ['JUNO', 'He’s getting away! Punch it!'],
  ],
  kill: [
    ['JUNO', 'Nice shot!'],
    ['JUNO', 'Splash one!'],
    ['JUNO', 'Good kill, Nova!'],
    ['HALE', 'Target destroyed.'],
  ],
  hurt: [
    ['JUNO', 'You’re hit bad, Nova! Grab a repair crystal, the green ones!'],
    ['JUNO', 'Your shields are down! Watch it!'],
    ['HALE', 'Your hull won’t take much more of that!'],
  ],
} satisfies Record<string, Line[]>;

export type LineKey = keyof typeof LINES;

// Every line has a recorded voice-over at /voice/<key>_<index>.m4a. A line used in more than one place
// keeps its first recording.
export const VOICE_ID = new Map<string, string>();
for (const [key, lines] of Object.entries(LINES) as [string, Line[]][]) lines.forEach(([, text], i) => { if (!VOICE_ID.has(text)) VOICE_ID.set(text, `${key}_${i}`); });
