class_name BoneFollow
extends Node3D
## Rides a bone of a Skeleton3D: a sibling of the skeleton (a child of the model root: extra children under a Skeleton3D froze the body in its rest pose) that copies the bone's animated pose every
## frame. (A BoneAttachment3D added at runtime left the body in its rest pose here, so this is a plain node.)

var skeleton: Skeleton3D
var bone := -1
var offset := Transform3D.IDENTITY    # relative to the bone, rest pose


func _process(_dt: float) -> void:
	if skeleton != null and bone >= 0:
		transform = skeleton.transform * skeleton.get_bone_global_pose(bone) * offset
