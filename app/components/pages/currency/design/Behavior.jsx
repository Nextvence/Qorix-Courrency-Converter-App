import CustomSection from "../../../essentials/CustomSection";
import CustomGridSection from "../../../essentials/CustomGridSection";
import useNativeChange from "../../../essentials/useNativeChange";

export default function Behavior({ handleChange, data }) {
    const behavior = data.designSettings.behavior;
    const updateBehavior = (key, checked) => handleChange({
        target: "design",
        subTarget: "behavior",
        value: { ...behavior, [key]: checked },
    });
    const darkMode = useNativeChange(event => updateBehavior("darkModeSupport", event.currentTarget.checked));
    const originalPrice = useNativeChange(event => updateBehavior("showOriginalPriceOnHover", event.currentTarget.checked));
    return (
        <CustomGridSection
            heading="Behavior"
            description="Additional display options for the widget"
        >
            <CustomSection>
                <s-stack gap="small">
                    <s-switch ref={darkMode} checked={behavior?.darkModeSupport || undefined} label="Dark mode support" details="Auto-matches store dark theme" />
                    <s-switch ref={originalPrice} checked={behavior?.showOriginalPriceOnHover || undefined} label="Show original price on hover" details="Displays base price on mouseover on product page only" />
                </s-stack>
            </CustomSection>
        </CustomGridSection>
    )
}
