import { useEffect, useState } from "react";
import LanguageFlag from "./LanguageFlag";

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
                    <LanguageFlag flag={flag} />
                    {label && (
                        <s-text>{label}</s-text>
                    )}
                </div>
            </div>
        </div>
    );
}
