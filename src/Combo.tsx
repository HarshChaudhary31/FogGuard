import {
  useState,
  useRef,
  useId,
  useLayoutEffect,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, MapPin, TrainFront } from "lucide-react";
import { t } from "./main";
import "./combo.css";

type Option = {
  id: string;
  label: string;
  detail?: ReactNode;
  disabled?: boolean;
};
export function Combo({
  label,
  value,
  display,
  options,
  placeholder,
  train = false,
  onChange,
  onChoose,
  message,
  retry,
  disabled = false,
}: {
  label: string;
  value: string;
  display: string;
  options: Option[];
  placeholder: string;
  train?: boolean;
  onChange: (query: string) => void;
  onChoose: (id: string) => void;
  message?: string;
  retry?: () => void;
  disabled?: boolean;
}) {
  const id = useId(),
    input = useRef<HTMLInputElement>(null),
    menu = useRef<HTMLDivElement>(null);
  const [open, toggle] = useState(false),
    [text, type] = useState<string | null>(null),
    [index, focus] = useState(-1),
    [position, place] = useState<CSSProperties>({});
  const selected = options.findIndex((x) => x.id === value);
  const active =
    index >= 0 && index < options.length
      ? index
      : selected >= 0
        ? selected
        : options.findIndex((x) => !x.disabled);
  function close() {
    toggle(false);
    type(null);
    focus(-1);
    onChange("");
  }
  function choose(i: number) {
    const x = options[i];
    if (!x || x.disabled) return;
    close();
    if (x.id !== value) onChoose(x.id);
  }
  useLayoutEffect(() => {
    if (!open) return;
    function align() {
      const box = input.current!.getBoundingClientRect(),
        view = window.visualViewport;
      const bottom = (view?.height ?? innerHeight) + (view?.offsetTop ?? 0),
        top = view?.offsetTop ?? 0;
      const below = bottom - box.bottom - 14,
        above = box.top - top - 14,
        up = below < 210 && above > below;
      const width = Math.min(
        innerWidth - 24,
        Math.max(box.width, train ? 340 : 265),
      );
      place({
        width,
        left: Math.max(12, Math.min(box.left, innerWidth - width - 12)),
        maxHeight: Math.min(320, Math.max(70, up ? above : below)),
        ...(up
          ? { bottom: innerHeight - box.top + 6 }
          : { top: box.bottom + 6 }),
      });
    }
    align();
    window.addEventListener("scroll", align, true);
    window.addEventListener("resize", align);
    window.visualViewport?.addEventListener("resize", align);
    return () => {
      window.removeEventListener("scroll", align, true);
      window.removeEventListener("resize", align);
      window.visualViewport?.removeEventListener("resize", align);
    };
  }, [open, train]);
  useLayoutEffect(() => {
    if (open && active >= 0)
      menu.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active, options.length]);
  return (
    <div className="fgCombo">
      <label htmlFor={id}>{label}</label>
      <div className="fgField">
        {train ? <TrainFront size={18} /> : <MapPin size={18} />}
        <input
          required
          id={id}
          ref={input}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? id + "-list" : undefined}
          aria-activedescendant={
            open && active >= 0 ? id + "-" + active : undefined
          }
          disabled={disabled}
          autoComplete="off"
          placeholder={placeholder}
          title={display}
          value={text ?? display}
          onFocus={(e) => {
            toggle(true);
            e.target.select();
          }}
          onClick={() => toggle(true)}
          onBlur={close}
          onChange={(e) => {
            type(e.target.value);
            onChange(e.target.value);
            toggle(true);
            focus(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
              return;
            }
            if (e.key === "Enter" && open) {
              e.preventDefault();
              choose(active);
              return;
            }
            if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
            e.preventDefault();
            toggle(true);
            if (!open) return;
            const step = e.key === "ArrowDown" ? 1 : -1;
            for (let n = 1; n <= options.length; n++) {
              const i = (active + n * step + options.length) % options.length;
              if (!options[i].disabled) {
                focus(i);
                break;
              }
            }
          }}
        />
        <ChevronDown className="fgArrow" size={18} aria-hidden="true" />
      </div>
      {open &&
        createPortal(
          <div
            className={
              "fgOptions " + (train ? "trainOptions" : "stationOptions")
            }
            role="listbox"
            aria-label={label + " " + t("options", "विकल्प")}
            id={id + "-list"}
            ref={menu}
            style={position}
            onMouseDown={(e) => e.preventDefault()}
          >
            {options.map((x, i) => (
              <button
                className="link"
                type="button"
                role="option"
                id={id + "-" + i}
                aria-selected={x.id === value}
                tabIndex={-1}
                disabled={x.disabled}
                key={x.id}
                data-active={active === i}
                onClick={() => choose(i)}
              >
                <b>{x.label}</b>
                {x.detail && <small>{x.detail}</small>}
              </button>
            ))}
            {!options.length && (
              <div role="status">
                {message || t("No matching options", "कोई विकल्प नहीं")}
                {retry && (
                  <button type="button" className="link" onClick={retry}>
                    {t("Retry", "पुनः प्रयास")}
                  </button>
                )}
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
