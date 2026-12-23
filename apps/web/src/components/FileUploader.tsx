// FileUploader.tsx
import { useRef } from "react";

interface FileUploaderProps {
  children: React.ReactNode;
  onFileSelected: (file: File) => void;
}

export default function FileUploader({ children, onFileSelected }: FileUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    if (!selectedFile.name.toLowerCase().endsWith(".wbfs")) {
      alert("Please upload a .wbfs file");
      e.target.value = "";
      return;
    }

    onFileSelected(selectedFile);
    console.log("Valid File:", selectedFile.name);
  }


  return (
    <div
      onClick={() => inputRef.current?.click()}
      style={{ display: "contents" }}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".wbfs"
        onChange={handleFileChange}
        style={{ display: "none" }}
      />
      {children}
    </div>
  );
}
