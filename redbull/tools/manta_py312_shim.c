/* LD_PRELOAD shim: lets Mantaflow run in a Blender linked against Python 3.12.
 *
 * Mantaflow registers its "manta_main" extension with PyImport_AppendInittab() while Python is already
 * running; Python 3.12 turns that call into a fatal error. When the interpreter is up, this shim creates the
 * module right away and puts it in sys.modules instead, so the later "import manta_main" finds it.
 *
 *   gcc -shared -fPIC -O2 $(python3.12-config --includes) tools/manta_py312_shim.c -o build/manta_shim.so -ldl
 *   LD_PRELOAD=build/manta_shim.so blender -b -P ...
 */
#define PY_SSIZE_T_CLEAN
#define _GNU_SOURCE
#include <Python.h>
#include <dlfcn.h>
#include <stdio.h>

typedef int (*append_fn)(const char *, PyObject *(*)(void));

int PyImport_AppendInittab(const char *name, PyObject *(*initfunc)(void))
{
  if (!Py_IsInitialized()) {
    append_fn real = (append_fn)dlsym(RTLD_NEXT, "PyImport_AppendInittab");
    return real(name, initfunc);
  }
  PyGILState_STATE g = PyGILState_Ensure();
  PyObject *mods = PyImport_GetModuleDict();
  int rc = 0;
  if (!PyDict_GetItemString(mods, name)) {
    PyObject *m = initfunc();
    if (m == NULL) {
      PyErr_Print();
      rc = -1;
    }
    else {
      PyDict_SetItemString(mods, name, m);
      fprintf(stderr, "[manta shim] registered %s at runtime\n", name);
    }
  }
  PyGILState_Release(g);
  return rc;
}
