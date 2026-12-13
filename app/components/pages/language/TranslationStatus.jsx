import CustomGridSection from "../../essentials/CustomGridSection";
import CustomSection from "../../essentials/CustomSection";
import LanguageFlag from "../../essentials/LanguageFlag";
import { TRANSLATION_STEPS } from "../../../utils/translation-steps";

const STATUS_BADGES = {
  pending: { tone: "info", label: "Queued" },
  running: { tone: "info", label: "Translating" },
  completed: { tone: "success", label: "Live" },
  failed: { tone: "critical", label: "Failed" },
  primary: { tone: "success", label: "Store default" },
};
const NOT_TRANSLATED_BADGE = { tone: "neutral", label: "Not translated" };

const formatCount = (value) => Number(value || 0).toLocaleString();

function describeStatus(job) {
  if (!job || job.status === "cancelled") return "Not translated yet.";

  // Counts are for this run only: a sync of an already translated store translates
  // nothing new, so a zero count is left out instead of reading as "nothing is translated".
  const counts = [
    job.translatedFields &&
      `${formatCount(job.translatedFields)} ${job.translatedFields === 1 ? "field" : "fields"} translated`,
    job.failedFields && `${formatCount(job.failedFields)} couldn't be translated`,
  ].filter(Boolean);
  const progress = counts.map((count) => ` · ${count}`).join("");

  switch (job.status) {
    case "pending":
      return "Waiting to start…";
    case "running": {
      const step = TRANSLATION_STEPS[job.stepIndex];
      const stepText = step
        ? `Step ${job.stepIndex + 1} of ${job.totalSteps}: ${step.label}`
        : "Publishing";
      // While running, lastError holds a pause note, such as Gemini's limits being used up.
      const note = job.lastError ? ` · ${job.lastError}` : "";
      return `${stepText}${progress}${note}`;
    }
    case "completed":
      return `${counts.length ? counts.join(" · ") : "Up to date"} · Visible on your storefront`;
    case "failed":
      return job.lastError || "Translation stopped. Try again.";
    case "primary":
      return "This is your store's default language, so it doesn't need translating.";
    default:
      return "";
  }
}

function actionLabel(job) {
  if (!job || job.status === "cancelled") return "Translate";
  if (job.status === "failed") return "Retry";
  if (job.status === "completed") return "Sync new content";
  return null;
}

// Languages "Translate all" would start: never translated, stopped, or failed.
const needsFirstTranslation = (job) =>
  !job || job.status === "cancelled" || job.status === "failed";

export default function TranslationStatus({
  data,
  onTranslate,
  onTranslateAll,
}) {
  const {
    activeLanguages,
    languages,
    statuses,
    submittingLanguageCode,
    isTranslateSubmitting,
    isTranslatingAll,
    isDirty,
  } = data;
  const rows = activeLanguages
    .map((code) => languages.find((language) => language.code === code))
    .filter(Boolean);
  const untranslatedCount = rows.filter((language) =>
    needsFirstTranslation(statuses[language.code]),
  ).length;

  return (
    <CustomGridSection
      heading="Translation status"
      description="Your store content is translated automatically with AI: products, collections, menus, theme text, pages, blogs and more. A new language goes live on your storefront when its translation finishes."
    >
      <CustomSection>
        <s-stack gap="base">
          {isDirty && (
            <s-paragraph color="subdued">
              Save your changes to update translations.
            </s-paragraph>
          )}

          {untranslatedCount > 0 && (
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
            >
              <s-text color="subdued">
                {untranslatedCount === 1
                  ? "1 language isn't translated yet."
                  : `${untranslatedCount} languages aren't translated yet.`}
              </s-text>
              <s-button
                variant="primary"
                disabled={isDirty || isTranslateSubmitting}
                loading={isTranslatingAll}
                onClick={onTranslateAll}
              >
                Translate all
              </s-button>
            </s-grid>
          )}

          {rows.length === 0 ? (
            <s-paragraph color="subdued">
              Select languages above and save to start translating your store.
            </s-paragraph>
          ) : (
            rows.map((language, index) => {
              const job = statuses[language.code];
              const badge =
                (job && STATUS_BADGES[job.status]) || NOT_TRANSLATED_BADGE;
              const isWorking =
                job?.status === "pending" || job?.status === "running";
              const label = actionLabel(job);

              return (
                <s-stack key={language.code} gap="small">
                  {index > 0 && <s-divider />}
                  <s-grid
                    gridTemplateColumns="1fr auto"
                    gap="base"
                    alignItems="center"
                  >
                    <s-stack gap="small-200">
                      <s-stack
                        direction="inline"
                        gap="small"
                        alignItems="center"
                      >
                        <LanguageFlag flag={language.flag} />
                        <s-text type="strong">{language.name}</s-text>
                        <s-badge tone={badge.tone}>{badge.label}</s-badge>
                        {isWorking && (
                          <s-spinner
                            accessibilityLabel="Translating"
                            size="base"
                          />
                        )}
                      </s-stack>
                      <s-text color="subdued">{describeStatus(job)}</s-text>
                    </s-stack>
                    {label && (
                      <s-button
                        variant="secondary"
                        disabled={isDirty || isTranslateSubmitting}
                        loading={submittingLanguageCode === language.code}
                        onClick={() => onTranslate(language.code)}
                      >
                        {label}
                      </s-button>
                    )}
                  </s-grid>
                </s-stack>
              );
            })
          )}
        </s-stack>
      </CustomSection>
    </CustomGridSection>
  );
}
