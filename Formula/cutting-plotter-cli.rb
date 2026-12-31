class CuttingPlotterCli < Formula
  desc "Cut SVG files on USB vinyl cutting plotters"
  homepage "https://github.com/CodeBrauer/cutting-plotter-macos"
  url "https://github.com/CodeBrauer/cutting-plotter-macos/archive/refs/tags/v0.2.0.tar.gz"
  # TODO: placeholder, set the real checksum once the tag exists (see CONTRIBUTING.md).
  sha256 "0000000000000000000000000000000000000000000000000000000000000000"
  license "MIT"
  head "https://github.com/CodeBrauer/cutting-plotter-macos.git", branch: "main"

  depends_on :macos

  conflicts_with "plotutils", because: "both install a `plot` command"

  def install
    libexec.install "plot", "setup.sh", "lib", "devices"
    pkgshare.install "tests/mirror-test-f.svg"
    # The scripts look for lib/ and devices/ next to themselves, so no symlinks.
    bin.write_exec_script libexec/"plot"
    (bin/"plot-setup").write_env_script libexec/"setup.sh", {}
  end

  def caveats
    <<~EOS
      Connect the plotter, then finish the installation with:
        plot-setup
      It installs vpype, which converts the designs, and creates the print queue.
      This is the ./setup.sh that messages of plot refer to.

      Test design for the first cut:
        #{opt_pkgshare}/mirror-test-f.svg
    EOS
  end

  test do
    assert_match "dry run", shell_output("#{bin}/plot -h")

    # Finished HPGL needs no vpype. The option -n keeps it from being sent.
    (testpath/"job.hpgl").write "IN;PU0,0;PD400,800;PU;"
    assert_match "PD400,800", shell_output("#{bin}/plot -n job.hpgl")

    (testpath/"wide.hpgl").write "IN;PU0,0;PD100,99999;PU;"
    assert_match "ABORTED", shell_output("#{bin}/plot -n wide.hpgl 2>&1", 1)
  end
end
