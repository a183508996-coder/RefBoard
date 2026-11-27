param(
  [Parameter(Mandatory=$true)][string]$Png,
  [Parameter(Mandatory=$true)][string]$Ico,
  [string]$Exe
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$image = [System.Drawing.Bitmap]::new((Resolve-Path -LiteralPath $Png).Path)
$entries = [System.Collections.Generic.List[object]]::new()
try {
  foreach ($size in @(16,24,32,48,64,128,256)) {
    $bitmap = [System.Drawing.Bitmap]::new($size,$size,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $stream = [System.IO.MemoryStream]::new()
    try {
      $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
      $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $graphics.DrawImage($image,0,0,$size,$size)
      $bitmap.Save($stream,[System.Drawing.Imaging.ImageFormat]::Png)
      $entries.Add(@{Size=$size;Bytes=$stream.ToArray()})
    } finally { $stream.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }
  }
} finally { $image.Dispose() }
$out = [System.IO.File]::Create([System.IO.Path]::GetFullPath($Ico))
$writer = [System.IO.BinaryWriter]::new($out)
try {
  $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$entries.Count)
  $offset = 6 + 16 * $entries.Count
  foreach ($e in $entries) {
    $side = if($e.Size -eq 256){0}else{$e.Size}
    $writer.Write([byte]$side); $writer.Write([byte]$side)
    $writer.Write([byte]0); $writer.Write([byte]0)
    $writer.Write([uint16]1); $writer.Write([uint16]32)
    $writer.Write([uint32]$e.Bytes.Length); $writer.Write([uint32]$offset)
    $offset += $e.Bytes.Length
  }
  foreach($e in $entries){$writer.Write([byte[]]$e.Bytes)}
} finally { $writer.Dispose(); $out.Dispose() }

if ($Exe) {
  Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.ComponentModel;
public static class RefBoardIconResources {
  delegate bool Names(IntPtr module, IntPtr type, IntPtr name, IntPtr param);
  delegate bool Languages(IntPtr module, IntPtr type, IntPtr name, ushort lang, IntPtr param);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr LoadLibraryExW(string file,IntPtr reserved,uint flags);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool FreeLibrary(IntPtr module);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool EnumResourceNamesW(IntPtr module,IntPtr type,Names callback,IntPtr param);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool EnumResourceLanguagesW(IntPtr module,IntPtr type,IntPtr name,Languages callback,IntPtr param);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr BeginUpdateResourceW(string file,bool delete);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool UpdateResourceW(IntPtr update,IntPtr type,IntPtr name,ushort lang,byte[] data,uint size);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool EndUpdateResourceW(IntPtr update,bool discard);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr FindResourceExW(IntPtr module,IntPtr type,IntPtr name,ushort lang);
  [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr LoadResource(IntPtr module,IntPtr resource);
  [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr LockResource(IntPtr resource);
  [DllImport("kernel32.dll",SetLastError=true)] static extern uint SizeofResource(IntPtr module,IntPtr resource);
  class Group { public object Name; public ushort Lang; }
  static IntPtr Ptr(object name){return name is int ? (IntPtr)(int)name : Marshal.StringToHGlobalUni((string)name);}
  static void Release(object name,IntPtr ptr){if(name is string)Marshal.FreeHGlobal(ptr);}
  static byte[] Read(IntPtr module,IntPtr type,IntPtr name,ushort lang){
    var resource=FindResourceExW(module,type,name,lang);
    if(resource==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
    var data=new byte[SizeofResource(module,resource)];
    Marshal.Copy(LockResource(LoadResource(module,resource)),data,0,data.Length);return data;
  }
  public static string Replace(string exe,string ico){
    var bytes=File.ReadAllBytes(ico);int count=BitConverter.ToUInt16(bytes,4);
    if(count<1 || BitConverter.ToUInt16(bytes,2)!=1)throw new Exception("Invalid ICO");
    var groups=new List<Group>();var module=LoadLibraryExW(exe,IntPtr.Zero,34);
    if(module==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
    try {
      Names cb=(m,t,n,p)=>{
        object name=((ulong)n.ToInt64()<=65535)?(object)n.ToInt32():Marshal.PtrToStringUni(n);
        Languages lc=(lm,lt,ln,lang,lp)=>{groups.Add(new Group{Name=name,Lang=lang});return true;};
        EnumResourceLanguagesW(m,t,n,lc,IntPtr.Zero);return true;
      };
      EnumResourceNamesW(module,(IntPtr)14,cb,IntPtr.Zero);
    } finally {FreeLibrary(module);}
    if(groups.Count==0)groups.Add(new Group{Name=1,Lang=0});
    var groupData=new byte[6+14*count];Array.Copy(bytes,0,groupData,0,6);
    var images=new List<byte[]>();
    for(int i=0;i<count;i++){
      int src=6+16*i,dst=6+14*i;
      Array.Copy(bytes,src,groupData,dst,12);
      Array.Copy(BitConverter.GetBytes((ushort)(40000+i)),0,groupData,dst+12,2);
      int size=(int)BitConverter.ToUInt32(bytes,src+8),offset=(int)BitConverter.ToUInt32(bytes,src+12);
      var image=new byte[size];Array.Copy(bytes,offset,image,0,size);images.Add(image);
    }
    var update=BeginUpdateResourceW(exe,false);if(update==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
    bool committed=false;
    try {
      foreach(var g in groups){
        for(int i=0;i<count;i++)if(!UpdateResourceW(update,(IntPtr)3,(IntPtr)(40000+i),g.Lang,images[i],(uint)images[i].Length))throw new Win32Exception(Marshal.GetLastWin32Error());
        var n=Ptr(g.Name);try{if(!UpdateResourceW(update,(IntPtr)14,n,g.Lang,groupData,(uint)groupData.Length))throw new Win32Exception(Marshal.GetLastWin32Error());}finally{Release(g.Name,n);}
      }
      if(!EndUpdateResourceW(update,false))throw new Win32Exception(Marshal.GetLastWin32Error());
      committed=true;
    }finally{if(!committed)EndUpdateResourceW(update,true);}
    module=LoadLibraryExW(exe,IntPtr.Zero,34);
    if(module==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
    try{
      foreach(var g in groups){
        var n=Ptr(g.Name);byte[] actual;try{actual=Read(module,(IntPtr)14,n,g.Lang);}finally{Release(g.Name,n);}
        if(Convert.ToBase64String(actual)!=Convert.ToBase64String(groupData))throw new Exception("Group icon verification failed");
        for(int i=0;i<count;i++)if(Convert.ToBase64String(Read(module,(IntPtr)3,(IntPtr)(40000+i),g.Lang))!=Convert.ToBase64String(images[i]))throw new Exception("Icon image verification failed");
      }
    }finally{FreeLibrary(module);}
    return "Verified "+groups.Count+" icon groups; "+count+" sizes (16–256 px).";
  }
}
'@
  [RefBoardIconResources]::Replace((Resolve-Path -LiteralPath $Exe).Path,[System.IO.Path]::GetFullPath($Ico))
}
