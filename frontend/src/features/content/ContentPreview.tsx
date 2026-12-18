import * as youtube from "./providers/youtube";
import * as spotify from "./providers/spotify";
import * as twitter from "./providers/twitter";
import * as instagram from "./providers/instagram";
import * as pinterest from "./providers/pinterest";
import * as image from "./providers/image";
import * as quote from "./providers/quote";
import type { PreviewProps } from "./types";
import FallbackCard from "./FallbackCard";
const providers = { youtube, spotify, twitter, instagram, pinterest, image, quote };
export default function ContentPreview(props: PreviewProps) {
  const provider = providers[props.item.type as keyof typeof providers];
  const url = props.item.type === "image" ? props.item.imageUrl : props.item.link;
  if (!provider || provider.parse(url) === null) return <FallbackCard item={props.item} />;
  const Preview = provider.Preview;
  return <Preview key={`${props.item._id}:${url}`} {...props} />;
}
