import initJolt from 'jolt-physics/wasm-compat';

export const LAYER_STATIC = 0;
export const LAYER_MOVING = 1;
const STEP = 1 / 60;

export async function initPhysics() {
  const Jolt = await initJolt();
  const settings = new Jolt.JoltSettings();
  const pairFilter = new Jolt.ObjectLayerPairFilterTable(2);
  pairFilter.EnableCollision(LAYER_STATIC, LAYER_MOVING);
  pairFilter.EnableCollision(LAYER_MOVING, LAYER_MOVING);
  const bpStatic = new Jolt.BroadPhaseLayer(0), bpMoving = new Jolt.BroadPhaseLayer(1);
  const bpInterface = new Jolt.BroadPhaseLayerInterfaceTable(2, 2);
  bpInterface.MapObjectToBroadPhaseLayer(LAYER_STATIC, bpStatic);
  bpInterface.MapObjectToBroadPhaseLayer(LAYER_MOVING, bpMoving);
  settings.mObjectLayerPairFilter = pairFilter;
  settings.mBroadPhaseLayerInterface = bpInterface;
  settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(bpInterface, 2, pairFilter, 2);
  const jolt = new Jolt.JoltInterface(settings);
  Jolt.destroy(settings);
  return new PhysicsWorld(Jolt, jolt);
}

export class PhysicsWorld {
  constructor(Jolt, jolt) {
    this.Jolt = Jolt;
    this.jolt = jolt;
    this.system = jolt.GetPhysicsSystem();
    this.bodies = this.system.GetBodyInterface();
    this.ids = new Map();        // numeric id -> BodyID
    this.userData = new Map();   // numeric id -> arbitrary game object
    this.accumulator = 0;
    this.preStep = [];
    this._v3 = new Jolt.Vec3(0, 0, 0);
    this._r3 = new Jolt.RVec3(0, 0, 0);
    this._q = new Jolt.Quat(0, 0, 0, 1);
    this.bpFilter = new Jolt.DefaultBroadPhaseLayerFilter(jolt.GetObjectVsBroadPhaseLayerFilter(), LAYER_MOVING);
    this.objFilter = new Jolt.DefaultObjectLayerFilter(jolt.GetObjectLayerPairFilter(), LAYER_MOVING);
    this.bodyFilter = new Jolt.BodyFilter();
    this._ignore = -1;
    this.ignoreFilter = new Jolt.BodyFilterJS();
    this.ignoreFilter.ShouldCollide = (p) => Jolt.wrapPointer(p, Jolt.BodyID).GetIndexAndSequenceNumber() !== this._ignore;
    this.ignoreFilter.ShouldCollideLocked = () => true;
    this.shapeFilter = new Jolt.ShapeFilter();
    this.raySettings = new Jolt.RayCastSettings();
  }

  step(dt) {
    this.accumulator += dt;
    let n = 0;
    while (this.accumulator >= STEP && n < 5) {
      for (const fn of this.preStep) fn(STEP);
      this.jolt.Step(STEP, 1);
      this.accumulator -= STEP;
      n++;
    }
    if (n === 5) this.accumulator = 0;
  }

  _register(body) {
    const bid = body.GetID();
    const id = bid.GetIndexAndSequenceNumber();
    this.ids.set(id, bid);
    return id;
  }

  addPreStep(fn) { this.preStep.push(fn); return () => { this.preStep = this.preStep.filter((f) => f !== fn); }; }

  _create(shapeOrSettings, pos, motion, layer, activate, extra, yaw = 0) {
    const J = this.Jolt;
    const p = new J.RVec3(pos.x, pos.y, pos.z);
    const rot = yaw ? J.Quat.prototype.sRotation(new J.Vec3(0, 1, 0), yaw) : new J.Quat(0, 0, 0, 1);
    const cs = new J.BodyCreationSettings(shapeOrSettings, p, rot, motion, layer);
    if (extra) extra(cs);
    const body = this.bodies.CreateBody(cs);
    J.destroy(cs); J.destroy(p); J.destroy(rot);
    this.bodies.AddBody(body.GetID(), activate ? J.EActivation_Activate : J.EActivation_DontActivate);
    return this._register(body);
  }

  addStaticBox(center, half) {
    const J = this.Jolt;
    const h = new J.Vec3(half.x, half.y, half.z);
    const shape = new J.BoxShape(h, 0.05, null);
    J.destroy(h);
    return this._create(shape, center, J.EMotionType_Static, LAYER_STATIC, false);
  }

  /** Static triangle mesh from flat positions [x,y,z,...] and triangle indices. */
  addStaticMesh(positions, indices) {
    const J = this.Jolt;
    const verts = new J.VertexList();
    verts.resize(positions.length / 3);
    for (let i = 0; i < positions.length / 3; i++) {
      const f = verts.at(i);
      f.set_x(positions[i * 3]); f.set_y(positions[i * 3 + 1]); f.set_z(positions[i * 3 + 2]);
    }
    const tris = new J.IndexedTriangleList();
    tris.resize(indices.length / 3);
    for (let t = 0; t < indices.length / 3; t++) {
      const tri = tris.at(t);
      tri.set_mIdx(0, indices[t * 3]); tri.set_mIdx(1, indices[t * 3 + 1]); tri.set_mIdx(2, indices[t * 3 + 2]);
    }
    const mats = new J.PhysicsMaterialList();
    const ms = new J.MeshShapeSettings(verts, tris, mats);
    const result = ms.Create();
    if (result.HasError()) throw new Error(`mesh shape failed: ${result.GetError().c_str()}`);
    const shape = result.Get();
    shape.AddRef();
    const id = this._create(shape, { x: 0, y: 0, z: 0 }, J.EMotionType_Static, LAYER_STATIC, false);
    J.destroy(ms); J.destroy(verts); J.destroy(tris); J.destroy(mats);
    return id;
  }

  addDynamicBox(center, half, mass, opts = {}) {
    const J = this.Jolt;
    const h = new J.Vec3(half.x, half.y, half.z);
    const shape = new J.BoxShape(h, 0.05, null);
    J.destroy(h);
    return this._create(shape, center, J.EMotionType_Dynamic, LAYER_MOVING, true, (cs) => {
      cs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia;
      cs.mMassPropertiesOverride.mMass = mass;
    }, opts.yaw ?? 0);
  }

  rotationOf(id) {
    const q = this.bodies.GetRotation(this.ids.get(id));
    return { x: q.GetX(), y: q.GetY(), z: q.GetZ(), w: q.GetW() };
  }
  angularVelocityOf(id) {
    const v = this.bodies.GetAngularVelocity(this.ids.get(id));
    return { x: v.GetX(), y: v.GetY(), z: v.GetZ() };
  }
  pointVelocity(id, p) {
    this._r3.Set(p.x, p.y, p.z);
    const v = this.bodies.GetPointVelocity(this.ids.get(id), this._r3);
    return { x: v.GetX(), y: v.GetY(), z: v.GetZ() };
  }
  applyImpulse(id, imp, p) {
    this._v3.Set(imp.x, imp.y, imp.z);
    this._r3.Set(p.x, p.y, p.z);
    this.bodies.AddImpulse(this.ids.get(id), this._v3, this._r3);
  }
  setPositionAndRotation(id, pos, q) {
    this._r3.Set(pos.x, pos.y, pos.z);
    this._q.Set(q.x, q.y, q.z, q.w);
    this.bodies.SetPositionAndRotation(this.ids.get(id), this._r3, this._q, this.Jolt.EActivation_Activate);
    this._v3.Set(0, 0, 0);
    this.bodies.SetLinearVelocity(this.ids.get(id), this._v3);
    this.bodies.SetAngularVelocity(this.ids.get(id), this._v3);
  }

  /** Registers a body created elsewhere (vehicles, characters) so raycasts and removal know it. */
  adopt(body) { return this._register(body); }

  positionOf(id) {
    const p = this.bodies.GetPosition(this.ids.get(id));
    return { x: p.GetX(), y: p.GetY(), z: p.GetZ() };
  }

  velocityOf(id) {
    const v = this.bodies.GetLinearVelocity(this.ids.get(id));
    return { x: v.GetX(), y: v.GetY(), z: v.GetZ() };
  }

  removeBody(id) {
    const bid = this.ids.get(id);
    if (!bid) return;
    this.bodies.RemoveBody(bid);
    this.bodies.DestroyBody(bid);
    this.ids.delete(id);
    this.userData.delete(id);
  }

  /** Closest hit along a ray (dir need not be normalised). opts.ignore skips one body id. */
  raycast(origin, dir, maxDist, opts = {}) {
    const len = Math.hypot(dir.x, dir.y, dir.z);
    const d = { x: dir.x / len, y: dir.y / len, z: dir.z / len };
    this._ignore = opts.ignore ?? -1;
    return this._castOnce(origin, d, maxDist, opts.ignore === undefined ? this.bodyFilter : this.ignoreFilter);
  }

  _castOnce(o, d, maxDist, bodyFilter) {
    const J = this.Jolt;
    const ro = new J.RVec3(o.x, o.y, o.z), rd = new J.Vec3(d.x * maxDist, d.y * maxDist, d.z * maxDist);
    const ray = new J.RRayCast(ro, rd);
    const collector = new J.CastRayClosestHitCollisionCollector();
    this.system.GetNarrowPhaseQuery().CastRay(ray, this.raySettings, collector, this.bpFilter, this.objFilter, bodyFilter, this.shapeFilter);
    let out = null;
    if (collector.HadHit()) {
      const f = collector.mHit.mFraction;
      out = {
        bodyId: collector.mHit.mBodyID.GetIndexAndSequenceNumber(),
        distance: f * maxDist,
        point: { x: o.x + d.x * f * maxDist, y: o.y + d.y * f * maxDist, z: o.z + d.z * f * maxDist },
      };
    }
    J.destroy(collector); J.destroy(ray); J.destroy(ro); J.destroy(rd);
    return out;
  }
}
