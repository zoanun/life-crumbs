const WORD = "密码|口令|验证码|密钥|私钥|助记词|password|passwd|api[ _-]?key|token|secret";

// 私密内容存资料时用的名称，不能把密码、号码带进文件名
export function safeTitle(text) {
  const s = text.split("\n").map((x) => x.replace(/^[\s#>*|-]+/, "").trim()).find(Boolean)?.split(/[，。；！？,;!?]/)[0] || "";
  const m = s.match(new RegExp(`^.*?(?:${WORD}|身份证号?|卡号|工资|存款)`, "i"));
  return (m ? m[0] : s.split(/[:：=]/)[0]).replace(/[\x21-\x7e]*\d[\x21-\x7e]*|[\x21-\x7e]{10,}/g, " ").replace(/\s+/g, " ").trim().slice(0, 15) || "私密资料";
}
