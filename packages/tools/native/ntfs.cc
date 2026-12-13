// Windows x64, N-API 8. No JS callbacks while holding transient handles.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <winternl.h>
#include <sddl.h>
#include <node_api.h>
#include <string>
#include <memory>
#include <vector>
#include <cstddef>

namespace {
struct Handle {
  HANDLE h = nullptr;
  Handle() = default;
  explicit Handle(HANDLE x) : h(x) {}
  Handle(const Handle&) = delete;
  void close() { if (h && h != INVALID_HANDLE_VALUE) CloseHandle(h); h = nullptr; }
  ~Handle() { close(); }
};
struct Error { const char* code; DWORD detail; };
void check(bool ok, const char* code = "io.windows") {
  if (!ok) throw Error{code, GetLastError()};
}
void js(napi_status status) { if (status != napi_ok) throw Error{"io.argument",0}; }
using Name = std::wstring;
Name stringArg(napi_env env, napi_value v) {
  size_t n;
  js(napi_get_value_string_utf16(env, v, nullptr, 0, &n));
  check(n && n <= 255, "path.invalid");
  char16_t buf[256];
  js(napi_get_value_string_utf16(env, v, buf, n+1, &n));
  Name s(buf,buf+n);
  for (auto c : s) check(c >= 32 && !wcschr(L"\\/:*?\"<>|",c), "path.invalid");
  check(s.back()!=L'.' && s.back()!=L' ', "path.invalid");
  return s;
}
constexpr DWORD share = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE;
constexpr DWORD traverse = FILE_TRAVERSE | FILE_READ_ATTRIBUTES | SYNCHRONIZE;
using Create = NTSTATUS (NTAPI*)(PHANDLE, ACCESS_MASK, POBJECT_ATTRIBUTES,
  PIO_STATUS_BLOCK, PLARGE_INTEGER, ULONG, ULONG, ULONG, ULONG, PVOID, ULONG);
using SetInfo = NTSTATUS (NTAPI*)(HANDLE, PIO_STATUS_BLOCK, PVOID, ULONG, FILE_INFORMATION_CLASS);
template<class T> T nt(const char* name) {
  auto p = GetProcAddress(GetModuleHandleW(L"ntdll.dll"),name);
  check(p != nullptr,"io.api");
  return reinterpret_cast<T>(p);
}

BY_HANDLE_FILE_INFORMATION inspect(HANDLE h, bool directory) {
  BY_HANDLE_FILE_INFORMATION info{};
  check(GetFileType(h)==FILE_TYPE_DISK && GetFileInformationByHandle(h,&info),"path.type");
  check(!(info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DEVICE)) &&
        !!(info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)==directory &&
        (directory || info.nNumberOfLinks==1), "path.link");
  return info;
}

// One component per syscall. OPEN_REPARSE_POINT covers the final component only.
void child(Handle& out, HANDLE parent, Name name, bool directory,
           PSECURITY_DESCRIPTOR create = nullptr, bool optional = false) {
  UNICODE_STRING us{};
  us.Length = us.MaximumLength = static_cast<USHORT>(name.size()*sizeof(WCHAR));
  us.Buffer = name.data();
  OBJECT_ATTRIBUTES oa{};
  oa.Length=sizeof(oa); oa.RootDirectory=parent; oa.ObjectName=&us;
  oa.Attributes=OBJ_CASE_INSENSITIVE; oa.SecurityDescriptor=create;
  IO_STATUS_BLOCK io{};
  const DWORD access=directory ? traverse :
    (create ? FILE_GENERIC_WRITE | FILE_READ_ATTRIBUTES | DELETE : FILE_GENERIC_READ);
  const DWORD flags=0x00200000 /* FILE_OPEN_REPARSE_POINT */ |
    0x20 /* synchronous */ | (directory ? 1 : 0x40);
  auto status=nt<Create>("NtCreateFile")(&out.h,access,&oa,&io,nullptr,
    FILE_ATTRIBUTE_NORMAL,directory ? share : (create ? 0 : FILE_SHARE_READ),
    create ? 2 /* CREATE */ : 1 /* OPEN */,flags,nullptr,0);
  if (status<0) {
    out.h=nullptr;
    DWORD code=static_cast<DWORD>(status);
    if (optional && code==0xc0000034) return; // STATUS_OBJECT_NAME_NOT_FOUND
    throw Error{code==0xc0000043 ? "io.busy" : "io.open",code};
  }
  inspect(out.h,directory);
}
struct PrivateAcl {
  PSECURITY_DESCRIPTOR sd=nullptr;
  PrivateAcl() {
    Handle token;
    check(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token.h));
    DWORD n=0;
    GetTokenInformation(token.h,TokenUser,nullptr,0,&n);
    std::vector<BYTE> bytes(n);
    check(GetTokenInformation(token.h,TokenUser,bytes.data(),n,&n));
    LPWSTR sid=nullptr;
    check(ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(bytes.data())->User.Sid,&sid));
    std::unique_ptr<WCHAR,decltype(&LocalFree)> guard(sid,LocalFree);
    Name acl=Name(L"D:P(A;OICI;FA;;;")+sid+L")";
    check(ConvertStringSecurityDescriptorToSecurityDescriptorW(acl.c_str(),SDDL_REVISION_1,&sd,nullptr),"io.acl");
  }
  ~PrivateAcl(){LocalFree(sd);}
};
void volume(Handle& out, Name drive) {
  check(drive.size()==1 && drive[0]>=L'A' && drive[0]<=L'Z',"path.drive");
  Name dos=drive+L":", root=dos+L"\\";
  WCHAR device[512]{},fs[64]{};
  check(QueryDosDeviceW(dos.c_str(),device,512) &&
    Name(device).rfind(L"\\Device\\HarddiskVolume",0)==0 &&
    GetDriveTypeW(root.c_str())==DRIVE_FIXED,"path.drive");
  out.h=CreateFileW((L"\\\\?\\"+root).c_str(),traverse,share,nullptr,OPEN_EXISTING,
    FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
  inspect(out.h,true);
  DWORD flags=0;
  check(GetVolumeInformationByHandleW(out.h,nullptr,0,nullptr,nullptr,&flags,fs,64) &&
    Name(fs)==L"NTFS" && (flags&FILE_PERSISTENT_ACLS),"path.ntfs");
}
napi_value read(napi_env env,HANDLE parent,Name name,napi_value limit) {
  double max;
  js(napi_get_value_double(env,limit,&max));
  Handle file;
  child(file,parent,name,false);
  auto before=inspect(file.h,false);
  check(!before.nFileSizeHigh && before.nFileSizeLow<=max && max<=536870912,"io.budget");
  napi_value buffer;
  void* data;
  DWORD count=0,length=before.nFileSizeLow;
  js(napi_create_buffer(env,length,&data,&buffer));
  if (length) check(ReadFile(file.h,data,length,&count,nullptr));
  auto after=inspect(file.h,false);
  check(count==length && !after.nFileSizeHigh && after.nFileSizeLow==length &&
    !CompareFileTime(&before.ftLastWriteTime,&after.ftLastWriteTime),"io.changed");
  return buffer;
}
void discard(HANDLE h) {
  FILE_DISPOSITION_INFO d{TRUE};
  check(SetFileInformationByHandle(h,FileDispositionInfo,&d,sizeof(d)),"io.cleanup");
}
void writeNew(napi_env env,Handle& file,HANDLE parent,Name name,napi_value data) {
  void* p; size_t n;
  js(napi_get_buffer_info(env,data,&p,&n));
  check(n<=536870912,"io.budget");
  PrivateAcl acl;
  child(file,parent,name,false,acl.sd);
  DWORD count;
  check(WriteFile(file.h,p,static_cast<DWORD>(n),&count,nullptr) && count==n &&
        FlushFileBuffers(file.h),"io.write");
  inspect(file.h,false);
}
void publish(HANDLE parent,HANDLE temp,const Name& target,bool overwrite) {
  if (overwrite) { Handle current; child(current,parent,target,false,nullptr,true); }
  // FILE_RENAME_INFORMATION, same pinned parent, one namespace operation.
  struct Rename { BOOLEAN replace; HANDLE root; ULONG bytes; WCHAR name[256]; } r{};
  r.replace=overwrite ? TRUE : FALSE; r.root=parent; r.bytes=static_cast<ULONG>(target.size()*2);
  memcpy(r.name,target.data(),r.bytes);
  IO_STATUS_BLOCK io{};
  auto s=nt<SetInfo>("NtSetInformationFile")(temp,&io,&r,sizeof(r),
    static_cast<FILE_INFORMATION_CLASS>(10));
  if (s<0) throw Error{"io.replace",static_cast<DWORD>(s)};
}
constexpr napi_type_tag tag{0x914cf868182c99afULL,0x936bf1ab094f2903ULL};
enum Op { Drive, Directory, Private, Read, Save, Publish, Capture, Close, Count };
template<Op op> napi_value call(napi_env env,napi_callback_info info) {
  try {
    size_t n=4;
    napi_value a[4]{},result;
    js(napi_get_cb_info(env,info,&n,a,nullptr,nullptr));
    js(napi_get_undefined(env,&result));
    if constexpr (op==Count) {
      DWORD count;
      check(GetProcessHandleCount(GetCurrentProcess(),&count));
      js(napi_create_uint32(env,count,&result));
      return result;
    }
    check(n>=1,"io.argument");
    Handle* parent=nullptr;
    if constexpr (op!=Drive) {
      bool valid=false;
      js(napi_check_object_type_tag(env,a[0],&tag,&valid));
      check(valid,"io.argument");
      void* raw;
      js(napi_unwrap(env,a[0],&raw));
      parent=static_cast<Handle*>(raw);
      if constexpr (op==Close) { parent->close(); return result; }
      check(parent->h!=nullptr && n>=2,"io.closed");
    }
    if constexpr (op==Drive || op==Directory || op==Private) {
      auto dir=std::make_unique<Handle>();
      if constexpr (op==Drive) volume(*dir,stringArg(env,a[0]));
      else if constexpr (op==Private) {
        PrivateAcl acl;
        child(*dir,parent->h,stringArg(env,a[1]),true,acl.sd);
      } else child(*dir,parent->h,stringArg(env,a[1]),true);
      js(napi_create_object(env,&result));
      js(napi_type_tag_object(env,result,&tag));
      js(napi_wrap(env,result,dir.get(),[](napi_env,void* p,void*) {
        delete static_cast<Handle*>(p);
      },nullptr,nullptr));
      dir.release();
    } else if constexpr (op==Read) {
      check(n==3,"io.argument");
      return read(env,parent->h,stringArg(env,a[1]),a[2]);
    } else if constexpr (op==Save || op==Publish || op==Capture) {
      check(n==(op==Save ? 3 : 4),"io.argument");
      Handle first,second;
      auto name=stringArg(env,a[1]);
      try {
        writeNew(env,first,parent->h,name,a[2]);
        if constexpr (op==Save) publish(parent->h,first.h,L"checkpoint.json",true);
        else if constexpr (op==Publish) publish(parent->h,first.h,stringArg(env,a[3]),false);
        else {
          check(name.size()<=250,"path.invalid");
          writeNew(env,second,parent->h,name+L".json",a[3]);
        }
      } catch (...) {
        if (first.h) discard(first.h);
        if (second.h) discard(second.h);
        throw;
      }
    }
    return result;
  } catch (Error e) {
    auto msg=std::string(e.code)+" (Windows status "+std::to_string(e.detail)+")";
    napi_throw_error(env,e.code,msg.c_str());
  } catch (...) { napi_throw_error(env,"io.native","Native I/O failed"); }
  return nullptr;
}
}
NAPI_MODULE_INIT() {
  napi_property_descriptor ops[]={
    {"volume",nullptr,call<Drive>},{"directory",nullptr,call<Directory>},
    {"privateDir",nullptr,call<Private>},{"read",nullptr,call<Read>},
    {"publish",nullptr,call<Publish>},{"save",nullptr,call<Save>},{"capture",nullptr,call<Capture>},
    {"close",nullptr,call<Close>},{"handles",nullptr,call<Count>}
  };
  if (napi_define_properties(env,exports,sizeof(ops)/sizeof(*ops),ops)!=napi_ok) return nullptr;
  return exports;
}
