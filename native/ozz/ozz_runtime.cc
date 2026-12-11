// Thin C API over the ozz-animation runtime (sampling, blending, local-to-model) for use from JavaScript.
// Built to WebAssembly with scripts/ozz/build-wasm.sh. Handles are small integers; -1 means failure.
#include <emscripten.h>

#include <cstdint>
#include <map>
#include <memory>
#include <vector>

#include "ozz/animation/runtime/animation.h"
#include "ozz/animation/runtime/blending_job.h"
#include "ozz/animation/runtime/local_to_model_job.h"
#include "ozz/animation/runtime/sampling_job.h"
#include "ozz/animation/runtime/skeleton.h"
#include "ozz/base/io/archive.h"
#include "ozz/base/io/stream.h"
#include "ozz/base/maths/simd_math.h"
#include "ozz/base/maths/soa_transform.h"

namespace {
using ozz::animation::Animation;
using ozz::animation::BlendingJob;
using ozz::animation::LocalToModelJob;
using ozz::animation::SamplingJob;
using ozz::animation::Skeleton;

constexpr int kMaxLayers = 4;

struct Instance {
  int skeleton = -1;
  std::vector<ozz::math::SoaTransform> locals[kMaxLayers];
  std::vector<ozz::math::SoaTransform> blended;
  std::vector<ozz::math::Float4x4> models;
  std::vector<float> out;
  std::map<int, std::unique_ptr<SamplingJob::Context>> contexts;
};

std::vector<std::unique_ptr<Skeleton>> g_skeletons;
std::vector<std::unique_ptr<Animation>> g_animations;
std::vector<std::unique_ptr<Instance>> g_instances;

template <typename T>
bool LoadFrom(const uint8_t* data, int size, T* out) {
  ozz::io::MemoryStream stream;
  if (stream.Write(data, static_cast<size_t>(size)) != static_cast<size_t>(size)) return false;
  stream.Seek(0, ozz::io::Stream::kSet);
  ozz::io::IArchive archive(&stream);
  if (!archive.TestTag<T>()) return false;
  archive >> *out;
  return true;
}
}  // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE int ozz_load_skeleton(const uint8_t* data, int size) {
  auto s = std::make_unique<Skeleton>();
  if (!LoadFrom(data, size, s.get())) return -1;
  g_skeletons.push_back(std::move(s));
  return static_cast<int>(g_skeletons.size()) - 1;
}

EMSCRIPTEN_KEEPALIVE int ozz_skeleton_joint_count(int skeleton) {
  return g_skeletons.at(skeleton)->num_joints();
}

EMSCRIPTEN_KEEPALIVE const char* ozz_skeleton_joint_name(int skeleton, int joint) {
  return g_skeletons.at(skeleton)->joint_names()[joint];
}

EMSCRIPTEN_KEEPALIVE int ozz_load_animation(const uint8_t* data, int size) {
  auto a = std::make_unique<Animation>();
  if (!LoadFrom(data, size, a.get())) return -1;
  g_animations.push_back(std::move(a));
  return static_cast<int>(g_animations.size()) - 1;
}

EMSCRIPTEN_KEEPALIVE float ozz_animation_duration(int animation) {
  return g_animations.at(animation)->duration();
}

EMSCRIPTEN_KEEPALIVE int ozz_create_instance(int skeleton) {
  const Skeleton& s = *g_skeletons.at(skeleton);
  auto inst = std::make_unique<Instance>();
  inst->skeleton = skeleton;
  for (auto& l : inst->locals) l.resize(s.num_soa_joints());
  inst->blended.resize(s.num_soa_joints());
  inst->models.resize(s.num_joints());
  inst->out.resize(static_cast<size_t>(s.num_joints()) * 16);
  g_instances.push_back(std::move(inst));
  return static_cast<int>(g_instances.size()) - 1;
}

// Samples up to kMaxLayers animations, blends them by weight, converts to model space.
// Returns a pointer to joint_count * 16 floats (column-major matrices), valid until the next call.
EMSCRIPTEN_KEEPALIVE const float* ozz_evaluate(int instance, int count, const int* animations,
                                               const float* ratios, const float* weights) {
  Instance& inst = *g_instances.at(instance);
  const Skeleton& skeleton = *g_skeletons.at(inst.skeleton);
  if (count > kMaxLayers) count = kMaxLayers;

  BlendingJob::Layer layers[kMaxLayers];
  int used = 0;
  for (int i = 0; i < count; ++i) {
    if (weights[i] <= 0.f) continue;
    const Animation& anim = *g_animations.at(animations[i]);
    auto& ctx = inst.contexts[animations[i]];
    if (!ctx) ctx = std::make_unique<SamplingJob::Context>(skeleton.num_joints());
    SamplingJob sampling;
    sampling.animation = &anim;
    sampling.context = ctx.get();
    float r = ratios[i];
    sampling.ratio = r < 0.f ? 0.f : (r > 1.f ? 1.f : r);
    sampling.output = ozz::make_span(inst.locals[used]);
    if (!sampling.Run()) continue;
    layers[used].weight = weights[i];
    layers[used].transform = ozz::make_span(inst.locals[used]);
    ++used;
  }

  BlendingJob blend;
  blend.threshold = 0.1f;
  blend.rest_pose = skeleton.joint_rest_poses();
  blend.layers = ozz::span<const BlendingJob::Layer>(layers, used);
  blend.output = ozz::make_span(inst.blended);
  blend.Run();

  LocalToModelJob ltm;
  ltm.skeleton = &skeleton;
  ltm.input = ozz::make_span(inst.blended);
  ltm.output = ozz::make_span(inst.models);
  ltm.Run();

  for (size_t j = 0; j < inst.models.size(); ++j) {
    for (int c = 0; c < 4; ++c) ozz::math::StorePtrU(inst.models[j].cols[c], &inst.out[j * 16 + c * 4]);
  }
  return inst.out.data();
}

}  // extern "C"
