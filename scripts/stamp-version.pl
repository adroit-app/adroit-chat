#!/usr/bin/env perl
# Stamps a release version over the 0.0.0 placeholder in Cargo.toml, in the
# Cargo.lock entries of the workspace's own packages (the ones without a
# `source`), so `--locked` still holds, and in every package.json under
# packages/, so the crate and the npm packages go out at one version and a
# package's `workspace:*` dependencies resolve to it.
#
# The release workflow runs this before it builds, and `just ci` runs it on a
# copy, so a placeholder it no longer finds fails a pull request rather than a
# release. A file with nothing to stamp is an error for the same reason.
# Lines may end in CRLF: a Windows checkout without eol=lf has them.
use strict;
use warnings;

my ( $version, $dir ) = @ARGV;
die "usage: stamp-version.pl <version> [<dir>]\n" unless defined $version;
die "not a semver version: $version\n"
  unless $version =~ /\A[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?\z/;
$dir //= '.';

my $cargo_toml = sub { $_[0] =~ s/(\bversion\s*=\s*)"0\.0\.0"/$1"$version"/g };
my $cargo_lock =
  sub { $_[0] =~ s/(\r?\nversion = )"0\.0\.0"(?=\r?\n(?!source))/$1"$version"/g };
my $package_json = sub { $_[0] =~ s/(\r?\n  "version": )"0\.0\.0"/$1"$version"/g };

my @packages = sort glob "$dir/packages/*/package.json";
die "$dir/packages: no package.json to stamp\n" unless @packages;

my @stamps = (
    [ "$dir/Cargo.toml", $cargo_toml ],
    [ "$dir/Cargo.lock", $cargo_lock ],
    map { [ $_, $package_json ] } @packages,
);

for my $stamp (@stamps) {
    my ( $path, $apply ) = @$stamp;
    open my $in, '<:raw', $path or die "$path: $!\n";
    my $text = do { local $/; <$in> };
    close $in;

    die "$path: no 0.0.0 placeholder to stamp\n" unless $apply->($text);

    open my $out, '>:raw', $path or die "$path: $!\n";
    print {$out} $text;
    close $out;
}
