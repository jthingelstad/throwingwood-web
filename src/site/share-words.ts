// The words on /share/ for people to copy: the game in three lengths, and Jamie's answers
// to five questions. The answers are Jamie's own, spoken 2027-01-01 and only tidied: change
// them only with Jamie's words, and never add a quote Jamie did not say.
export const SENTENCE =
  "Kubb: Throwing Wood is a free kubb game for phones, computers and TVs that you can play with your friends.";

export const PARAGRAPH =
  "Kubb: Throwing Wood is a free kubb game with no ads. Play against bots or with friends, with up to twelve people on the same pitch. It has four games: kubb by the U.S. championship rules, Andy Terveer’s Baseball Kubb, Speed Kubb and Power Kubb. It plays in a web browser and on iPhone, iPad, Apple TV, Android and Playdate. Jamie Thingelstad makes it as a hobby.";

export const STORY = [
  "Jamie Thingelstad learned to play kubb in his friend Garrick van Buren’s backyard. In February 2012 they played their first tournament in Minneapolis with Jim Bernard, as the Kubbchucks. That summer the team played at the U.S. National Kubb Championship.",
  "The same year, Jamie and Garrick started Planet Kubb, a group of websites for kubb players. They also came up with Planet Kubb Notation, a way to write down every throw in a game.",
  "Jamie wanted a kubb video game for people who know how kubb is played. In November 2026 he started one for the Playdate, a small handheld with a crank. Soon it was in web browsers and on phones and TVs, and friends could play each other from anywhere. Two AI tools, Claude and Codex, write the code.",
  "Other kubb players are part of it too. Andy Terveer created Baseball Kubb and helped bring it to the game. Tyler Thingelstad had the idea for game modes. The bots are measured against 150 real tournament games that were scored for Planet Kubb.",
  "Throwing Wood is free and has no ads.",
];

export const QUESTIONS: { q: string; a: string[] }[] = [
  {
    q: "How did you get into kubb?",
    a: [
      "My friend Garrick van Buren discovered the game. I think some friends from Europe were visiting and introduced him to it. Not long after that, he invited a few of us to play in his backyard one evening. I think Jim Bernard was there too. We were still learning what we were doing when Garrick asked if Jim and I would want to play in the Loppet kubb tournament. We did, and that’s where our team, the Kubbchucks, started.",
      "Garrick and I later started Planet Kubb. Most notably, we came up with Planet Kubb Notation, a system for writing down what happens in a kubb game. Garrick also wrote a book about kubb, Rebuilding Blocks. We had a lot of fun playing kubb for many, many years.",
    ],
  },
  {
    q: "Why make a video game of it?",
    a: [
      "I had thought for a long time about a high-quality kubb game for people who really know how kubb is played. There are some kubb games out there, but I never found one that felt like the real thing.",
      "It started with the idea of an app for scoring a game from the side of the pitch, in Planet Kubb Notation. I just didn’t have the capabilities or the time to pull that off. With the work I’ve been doing with Claude and Codex, I thought it might be worth a try. The first one was a very simple version for the Playdate. From there I decided to try to put it on the web, and the rest is kind of history.",
    ],
  },
  {
    q: "What was hardest to get right?",
    a: [
      "The kubb gameplay. There’s a huge difference between throwing blocks of wood in a physics engine and playing kubb. We spent a lot of time on how a kubb throw behaves, and on how throwing should work for the player.",
      "A good example is a throw from an advantage line into a group of kubbs that have been drilled. Players throw it like a line drive. They get lower to the ground, they throw very hard, and the baton doesn’t rotate. It’s a very different throw from an eight-meter throw at a baseline kubb. That took many, many hours of work with Claude and Codex to get right, and thousands of simulations.",
    ],
  },
  {
    q: "What do you like best in it?",
    a: [
      "Kubb is not something you do by yourself. It’s something you do with friends. You can play six on six online, on all kinds of devices, and I think that’s awesome. Emotes make it more fun, and so does earning chips to buy more emotes.",
      "Tyler brought the idea of modes to the game, and I think modes are amazing. Speed Kubb is something you could never do in real life, not easily. Power Kubb is completely different again. Baseball Kubb was very fun to discover, and then to connect with Andy Terveer, learn what he was planning for it and bring it into Throwing Wood.",
    ],
  },
  {
    q: "What would you tell a kubb player who doesn’t play video games?",
    a: [
      "Throwing Wood is a super fun way to relax and play with other kubb players. You can explore your strategy for different situations, and try ways to play kubb that wouldn’t be possible otherwise. It’s less a video game and more a casual way to play kubb, for the times when you can’t set up a pitch and throw wood in the real world.",
    ],
  },
];
