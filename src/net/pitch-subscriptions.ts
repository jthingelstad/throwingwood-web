import { onEmotesGate, onEmotesBought, onEmotesFavSaved } from "./emotes.ts";

export function subscribeEmotes(pitch) {
  const stopGate = onEmotesGate(() => {
    if (pitch.emotesOn() !== pitch.emotesWere) {
      pitch.emotesWere = pitch.emotesOn();
      if (!pitch.emotesWere) pitch.emotePlaces?.clearAll();
      else pitch.loadEmoteMine();
      pitch.room?.rejoin();
    }
  });
  const stopBought = onEmotesBought(() => pitch.emoteCardAgain(true));
  const stopFav = onEmotesFavSaved((mine) => {
    if (mine && pitch.emotesOn()) pitch.emoteMine = mine;
  });

  return () => {
    stopGate();
    stopBought();
    stopFav();
    pitch.emoteMineAsk = (pitch.emoteMineAsk ?? 0) + 1;
  };
}
