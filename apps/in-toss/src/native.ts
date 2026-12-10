import { File as TossFile, Share } from "@apps-in-toss/web-framework";
import { APP_NAME } from "./config";

export async function saveImage(file: File) {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("이미지를 읽지 못했어요."));
    reader.readAsDataURL(file);
  });
  await TossFile.saveBase64({ data, fileName: file.name, mimeType: file.type });
}
export async function shareApp() {
  const link = await Share.createLink({ path: `intoss://${APP_NAME}` });
  await Share.sendMessage({
    message: `우리 단톡방 기록을 Talk Recap에서 만나 보세요.\n${link}`,
  });
}
