import DynamicImages from "../dynamic-images/DynamicImages";
import TextTranslator from "./TextTranslator";

/** The Language page's "Manual translate" tab: untranslated text, then images by language. */
export default function ManualTranslate() {
  return (
    <s-stack gap="large">
      <TextTranslator />
      <DynamicImages />
    </s-stack>
  );
}
