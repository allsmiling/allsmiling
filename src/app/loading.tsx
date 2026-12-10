import { SmilingLoader } from "@/components/SmilingLoader";

export default function Loading() {
  return (
    <div className="mx-auto flex min-h-[55vh] max-w-6xl items-center justify-center px-5">
      <SmilingLoader label="正在翻開兜笑了頁面" />
    </div>
  );
}
