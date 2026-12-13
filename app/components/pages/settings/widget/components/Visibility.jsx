import useNativeChange from "../../../../essentials/useNativeChange";

export default function Visibility({ data, handleChange }) {
    const visibility = data?.widgetSettings?.visibility || { enableOnDesktop: true, enableOnMobile: true };
    const enableOnDesktop = visibility.enableOnDesktop !== false;
    const enableOnMobile = visibility.enableOnMobile !== false;
    const showModalOnFirstLoad = visibility.showModalOnFirstLoad === true;

    const updateVisibility = (key, checked) => handleChange({
        target: "widget",
        subTarget: "visibility",
        value: { ...visibility, [key]: checked },
    });
    const desktop = useNativeChange(event => updateVisibility("enableOnDesktop", event.currentTarget.checked));
    const mobile = useNativeChange(event => updateVisibility("enableOnMobile", event.currentTarget.checked));
    const firstLoadModal = useNativeChange(event => updateVisibility("showModalOnFirstLoad", event.currentTarget.checked));
    return (
      <div style={{ display: "grid", gap: "7px" }}>
        <div style={{ display: "grid", gap: "3px" }}>
          <s-heading>Visibility</s-heading>
          <s-paragraph color="subdued">
            You can control the visibility of the widget on different devices.
          </s-paragraph>
        </div>
        <div style={{ display: "grid", gap: "5px" }}>
          <s-switch
            label="Show on desktop"
            details=""
            checked={enableOnDesktop || undefined}
            ref={desktop}
          />
          <s-switch
            label="Show on mobile"
            details=""
            checked={enableOnMobile || undefined}
            ref={mobile}
          />
          <s-switch
            label="Show modal on first load"
            details="Asks visitors to pick a language and currency once per browser session."
            checked={showModalOnFirstLoad || undefined}
            ref={firstLoadModal}
          />
        </div>
      </div>
    );
}
