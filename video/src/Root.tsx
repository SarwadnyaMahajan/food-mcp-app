import { Composition } from "remotion";
import { Film, LENGTH } from "./Film";

export const Root = () => <Composition id="Film" component={Film} durationInFrames={LENGTH} fps={30} width={1920} height={1080} />;
