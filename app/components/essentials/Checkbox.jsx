import * as Flags from "country-flag-icons/react/3x2";
import { useEffect, useState } from "react";

const FLAG_VIEWBOX_OVERRIDES = {
    BQ_SE: "0 0 900 600",
    ES_CT: "0 0 810 540",
};

export default function Checkbox({
    label,
    checked = false,
    onChange = () => { },
    flag,
}) {
    const [isChecked, setIsChecked] = useState(checked);

    useEffect(() => {
        setIsChecked(checked);
    }, [checked]);

    const handleUpdateCheckbox = () => {
        const nextChecked = !isChecked;
        setIsChecked(nextChecked);
        onChange(nextChecked);
    };
    const FlagComponent = flag ? Flags[flag] : null;
    const viewBoxOverride = flag ? FLAG_VIEWBOX_OVERRIDES[flag] : undefined;
    const flagSvgProps = {
        width: "100%",
        height: "100%",
        style: { width: "100%", height: "100%", display: "block" },
        ...(viewBoxOverride ? { viewBox: viewBoxOverride } : {}),
    };

    return (
        <div>
            <div style={{
                display: "flex",
                flexWrap: "nowrap",
                alignItems: "center",
                gap: "7px",
                maxWidth: "fit-content",
                width: "100%"
            }}>
                <s-checkbox checked={isChecked} onChange={handleUpdateCheckbox} />
                <div onClick={handleUpdateCheckbox} style={{ maxWidth: "fit-content", display: "flex", alignItems: "center", gap: "7px", flexWrap: "nowrap", cursor: "pointer" }}>
                    {FlagComponent && (
                        <div style={{ width: "20px", height: "14px", flexShrink: 0, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <FlagComponent {...flagSvgProps} />
                        </div>
                    )}
                    {label && (
                        <s-text>{label}</s-text>
                    )}
                </div>
            </div>
        </div>
    );
}