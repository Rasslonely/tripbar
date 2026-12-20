import { Composition } from "remotion";
import { TripbarPitchDemo } from "./TripbarPitchDemo";
import { TripbarUserflow } from "./TripbarUserflow";
import { TOTAL_FRAMES, VIDEO_FPS, VIDEO_H, VIDEO_W } from "./theme";

export function RemotionRoot() {
  return (
    <>
      <Composition
        id="TripbarUserflow"
        component={TripbarUserflow}
        durationInFrames={TOTAL_FRAMES}
        fps={VIDEO_FPS}
        width={VIDEO_W}
        height={VIDEO_H}
      />
      <Composition
        id="TripbarPitchDemo"
        component={TripbarPitchDemo}
        durationInFrames={7200}
        fps={VIDEO_FPS}
        width={VIDEO_W}
        height={VIDEO_H}
      />
    </>
  );
}
