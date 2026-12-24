// 缩小并压缩图片；设备不支持 webp 时用 jpeg，读不了的格式原样保存
export async function shrink(blob, max) {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = activeDocument.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const to = (type) => new Promise((ok) => c.toBlob(ok, type, 0.82));
    let out = await to("image/webp");
    if (out?.type !== "image/webp") out = await to("image/jpeg");
    if (out) return { data: await out.arrayBuffer(), ext: out.type === "image/webp" ? "webp" : "jpg" };
  } catch { /* 读不了，下面原样保存 */ }
  const ext = (blob.name?.match(/\.(\w{2,5})$/)?.[1] || blob.type?.split("/")[1] || "png").toLowerCase();
  return { data: await blob.arrayBuffer(), ext: ext === "jpeg" ? "jpg" : ext };
}
