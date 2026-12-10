#pragma once

#include <L3Highlights/HybridL3HighlightsSpec.hpp>

namespace margelo::nitro::app::l3highlights {

class HybridL3Highlights : public HybridL3HighlightsSpec {
public:
  HybridL3Highlights() = default;

  std::optional<ArrayBuffer> tokenize(const std::string& source, double language) override;
};

} // namespace margelo::nitro::app::l3highlights
