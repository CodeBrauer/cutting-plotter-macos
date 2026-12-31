cask "cutting-plotter" do
  version "0.2.0"
  # TODO: placeholder, set the real checksum once the release exists (see CONTRIBUTING.md).
  sha256 "0000000000000000000000000000000000000000000000000000000000000000"

  url "https://github.com/CodeBrauer/cutting-plotter-macos/releases/download/v#{version}/Cutting.Plotter_#{version}_aarch64.dmg"
  name "Cutting Plotter"
  desc "Cut SVG files on USB vinyl cutting plotters"
  homepage "https://github.com/CodeBrauer/cutting-plotter-macos"

  depends_on arch: :arm64
  depends_on macos: :sonoma

  app "Cutting Plotter.app"

  zap trash: [
    "~/Library/Caches/com.codebrauer.cutting-plotter",
    "~/Library/Preferences/com.codebrauer.cutting-plotter.plist",
    "~/Library/WebKit/com.codebrauer.cutting-plotter",
  ]

  caveats <<~EOS
    The app is not notarised, so macOS blocks it after the installation and after
    every update. Open it, close the message with Done, then click Open Anyway in
    System Settings > Privacy & Security.
  EOS
end
