import Image from "next/image";

// Put your own image ids here (NEXT_PUBLIC_IMAGEPP_ID), e.g. from `imagepp upload photo.jpg`.
const ID = process.env.NEXT_PUBLIC_IMAGEPP_ID || "6MnvYGd8DY5TxWy_";

export default function Page() {
  return (
    <main>
      <h1>next/image from imagepp</h1>

      <h2>Responsive (srcset of Next's widths)</h2>
      <Image src={ID} alt="photo" width={800} height={600} sizes="(max-width: 900px) 100vw, 900px" />

      <h2>Your own transformation: a face-centred square, black and white</h2>
      <Image src={`c_fill,w_300,h_300,g_face,e_grayscale/${ID}`} alt="face" width={300} height={300} />

      <h2>Fill a box, one exact version</h2>
      <div style={{ position: "relative", width: "100%", height: 240 }}>
        <Image src={`v1/${ID}`} alt="banner" fill sizes="100vw" style={{ objectFit: "cover" }} />
      </div>

      <h2>Letters avatar</h2>
      <Image src="initials:Ana Roy" alt="Ana Roy" width={96} height={96} quality={90} />
    </main>
  );
}
