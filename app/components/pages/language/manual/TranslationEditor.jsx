import FieldInput from "./FieldInput";
import OriginalText from "./OriginalText";

const STATUS_BADGES = {
  untranslated: { tone: "caution", label: "Untranslated" },
  outdated: { tone: "warning", label: "Outdated" },
};

/**
 * Key for one draft. Fields of different resources (a product and its options) can share
 * keys, and an HTML field has one draft per sentence (`part`).
 */
export const draftKey = (resourceId, key, part = null) => `${resourceId}|${key}${part === null ? "" : `|${part}`}`;

/** The pieces a field is translated in: its sentences for HTML, else the whole value. */
const piecesOf = (field) =>
  field.segments
    ? field.segments.map((original, part) => ({ part, original, translation: field.translationSegments[part] }))
    : [{ part: null, original: field.original, translation: field.translation }];

/** Whether any piece of a field has an unsaved edit. */
export const isFieldEdited = (resourceId, field, drafts) =>
  piecesOf(field).some(({ part }) => draftKey(resourceId, field.key, part) in drafts);

/** The value to save for an edited field: text, or { segments } for HTML. */
export function fieldValue(resourceId, field, drafts) {
  const pieces = piecesOf(field).map(({ part, translation }) => {
    const id = draftKey(resourceId, field.key, part);
    return id in drafts ? drafts[id] : translation;
  });
  return field.segments ? { segments: pieces } : pieces[0];
}

function FieldRow({ section, field, drafts, setDrafts, languageLabel, disabled }) {
  const edited = isFieldEdited(section.resourceId, field, drafts);
  // In a market, a field without its own translation shows the language's, which buyers there see.
  const badge = field.inherited ? { tone: "neutral", label: "From all markets" } : STATUS_BADGES[field.status];
  const setValue = (part, translation, value) =>
    setDrafts((previous) => {
      const id = draftKey(section.resourceId, field.key, part);
      const next = { ...previous };
      if (value === translation) delete next[id];
      else next[id] = value;
      return next;
    });

  // The same text already has a translation elsewhere in the theme.
  const reusable = field.reuseSegments || (field.reuse ? [field.reuse] : null);
  const useExisting = () =>
    setDrafts((previous) => {
      const next = { ...previous };
      piecesOf(field).forEach(({ part }, index) => {
        next[draftKey(section.resourceId, field.key, part)] = reusable[index];
      });
      return next;
    });

  return (
    <s-stack gap="small-200">
      <s-stack direction="inline" gap="small-200" alignItems="center">
        <s-text type="strong">{field.label}</s-text>
        {edited ? <s-badge tone="info">Edited</s-badge> : badge && <s-badge tone={badge.tone}>{badge.label}</s-badge>}
      </s-stack>
      {reusable && !edited && (
        <s-banner tone="info">
          {`This exact text is already translated into ${languageLabel} somewhere else in your theme.`}
          <s-button slot="secondary-actions" disabled={disabled || undefined} onClick={useExisting}>
            Use that translation
          </s-button>
        </s-banner>
      )}
      {piecesOf(field).map(({ part, original, translation }) => {
        const id = draftKey(section.resourceId, field.key, part);
        return (
          <s-grid key={part ?? "value"} gridTemplateColumns="1fr 1fr" gap="base" alignItems="start">
            <OriginalText text={original} label={`original ${field.label}`} />
            <FieldInput
              field={{ ...field, original }}
              value={id in drafts ? drafts[id] : translation}
              languageLabel={languageLabel}
              disabled={disabled}
              onChange={(value) => setValue(part, translation, value)}
            />
          </s-grid>
        );
      })}
    </s-stack>
  );
}

/**
 * One item's original text next to this language's translation, typed by hand or
 * translated again with AI. With a market, edits apply to buyers in that market only.
 */
export default function TranslationEditor({
  item,
  languageLabel,
  marketLabel,
  drafts,
  setDrafts,
  saving,
  retranslating,
  onSave,
  onRetranslate,
  onDiscard,
}) {
  const dirtyCount = Object.keys(drafts).length;
  const scope = marketLabel ? `${languageLabel} for ${marketLabel}` : languageLabel;
  return (
    <s-stack gap="base">
      <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="start">
        <s-stack gap="small-200">
          <s-heading>{item.title}</s-heading>
          {item.description && <s-text color="subdued">{item.description}</s-text>}
        </s-stack>
        <s-stack direction="inline" gap="small-200">
          {dirtyCount > 0 && (
            <s-button variant="tertiary" disabled={saving || undefined} onClick={onDiscard}>
              Discard
            </s-button>
          )}
          <s-button
            icon="wand"
            disabled={saving || dirtyCount > 0 || undefined}
            loading={retranslating || undefined}
            onClick={onRetranslate}
          >
            Retranslate with AI
          </s-button>
          <s-button
            variant="primary"
            disabled={saving || !dirtyCount || undefined}
            loading={(saving && !retranslating) || undefined}
            onClick={onSave}
          >
            Save
          </s-button>
        </s-stack>
      </s-grid>
      <s-paragraph color="subdued">
        {dirtyCount > 0
          ? "Save or discard your changes to retranslate with AI."
          : `Retranslate with AI replaces this item's ${scope} translations, including your edits. Or type a translation next to each original and save.`}
      </s-paragraph>
      {marketLabel && (
        <s-banner tone="info">
          {`Changes here apply to buyers in ${marketLabel} only. Fields marked "From all markets" show the ${languageLabel} translation every market uses until you change them.`}
        </s-banner>
      )}

      <s-grid gridTemplateColumns="1fr 1fr" gap="base">
        <s-text color="subdued">Original</s-text>
        <s-text color="subdued">{languageLabel}</s-text>
      </s-grid>
      <s-divider />

      {!item.sections.length && <s-paragraph color="subdued">Everything here is translated.</s-paragraph>}

      {item.sections.map((section, index) => (
        <s-stack key={section.resourceId} gap="base">
          {/* An option and its values share a heading; show it once, above the option. */}
          {index > 0 && section.heading !== item.sections[index - 1].heading && <s-divider />}
          {section.heading && section.heading !== item.sections[index - 1]?.heading && (
            <s-heading>{section.heading}</s-heading>
          )}
          {section.fields.map((field) => (
            <FieldRow
              key={field.key}
              section={section}
              field={field}
              drafts={drafts}
              setDrafts={setDrafts}
              languageLabel={languageLabel}
              disabled={saving}
            />
          ))}
        </s-stack>
      ))}
    </s-stack>
  );
}
