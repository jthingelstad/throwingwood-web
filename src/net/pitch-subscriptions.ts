import type { Pitch } from "./pitch.ts";
import { onEmotesGate, onEmotesBought, onEmotesFavSaved } from "./emotes.ts";

export function subscribeEmotes(pitch: Pitch) {
  const stopGate = onEmotesGate(() => {
    if (pitch.emotesOn() !== pitch.emotesWere) {
      pitch.emotesWere = pitch.emotesOn();
      if (!pitch.emotesWere) pitch.emotePlaces?.clearAll();
      else pitch.loadEmoteMine();
      pitch.room?.rejoin();
    }
  });
  const stopBought = onEmotesBought(() => pitch.emoteCardAgain(true));
  const stopFav = onEmotesFavSaved((mine: Record<string, any>) => {
    if (mine && pitch.emotesOn()) pitch.emoteMine = mine;
  });

  return () => {
    stopGate();
    stopBought();
    stopFav();
    pitch.emoteMineAsk = (pitch.emoteMineAsk ?? 0) + 1;
  };
}
